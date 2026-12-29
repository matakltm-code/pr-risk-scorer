import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findExistingCommentId,
  generateOptionalAiSummary,
  getDiff,
  loadPullRequestEvent,
  loadRepoConfig,
  parseAdapter,
  parseThreshold,
  readInput,
  runAction,
  upsertPrComment,
  writeOutputs,
} from '../src/actionCore';
import { REPORT_MARKER } from '../src/reporter';
import { scoreDiff } from '../src/scorer';

const ENV_KEYS = [
  'INPUT_ADAPTER',
  'INPUT_FAIL_ABOVE',
  'INPUT_COMMENT_ON_PR',
  'INPUT_AI_SUMMARY',
  'INPUT_CONFIG_PATH',
  'INPUT_GITHUB_TOKEN',
  'GITHUB_TOKEN',
  'GITHUB_REPOSITORY',
  'GITHUB_EVENT_PATH',
  'GITHUB_OUTPUT',
  'GITHUB_STEP_SUMMARY',
  'GEMINI_API_KEY',
];

function createTempRepo(files: Array<Record<string, string>>): {
  dir: string;
  shas: string[];
} {
  const dir = mkdtempSync(join(tmpdir(), 'pr-risk-action-test-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir });

  const shas: string[] = [];
  for (const [idx, snapshot] of files.entries()) {
    for (const [name, content] of Object.entries(snapshot)) {
      const target = join(dir, name);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content, 'utf8');
    }
    execFileSync('git', ['add', '.'], { cwd: dir });
    execFileSync('git', ['commit', '-q', '-m', `commit-${idx}`], { cwd: dir });
    shas.push(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim());
  }

  return { dir, shas };
}

describe('actionCore helpers', () => {
  const savedEnv: Record<string, string | undefined> = {};
  const originalCwd = process.cwd();
  const originalExitCode = process.exitCode;
  let tempDirs: string[] = [];

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    tempDirs = [];
    process.exitCode = undefined;
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    process.chdir(originalCwd);
    process.exitCode = originalExitCode;
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
    for (const dir of tempDirs) {
      rmSync(dir, { recursive: true, force: true });
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('parses inputs, adapters, and clamped thresholds safely', () => {
    expect(readInput('adapter', 'generic')).toBe('generic');
    process.env.INPUT_ADAPTER = '  TypeScript  ';
    expect(readInput('adapter', 'generic')).toBe('TypeScript');

    expect(parseAdapter('LARAVEL')).toBe('laravel');
    expect(parseAdapter('unknown')).toBe('generic');

    expect(parseThreshold('not-a-number')).toBe(70);
    expect(parseThreshold('-10')).toBe(0);
    expect(parseThreshold('150')).toBe(100);
    expect(parseThreshold('55')).toBe(55);
  });

  it('loads valid .pr-risk.json config and safely ignores invalid entries or JSON', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pr-risk-cfg-'));
    tempDirs.push(dir);

    expect(loadRepoConfig(join(dir, 'missing.json'))).toEqual({});

    const validPath = join(dir, '.pr-risk.json');
    writeFileSync(
      validPath,
      JSON.stringify({
        failAbove: 120.4,
        weights: { migrations: 40, tests: -5, secrets: 'bad', apiContracts: 10 },
        ignore: ['generated/**', '', 42, '  '],
      }),
    );
    expect(loadRepoConfig(validPath)).toEqual({
      failAbove: 100,
      weights: { migrations: 40, apiContracts: 10 },
      ignore: ['generated/**'],
    });

    const badPath = join(dir, 'bad.json');
    writeFileSync(badPath, '{ not json');
    expect(loadRepoConfig(badPath)).toEqual({});
    expect(console.warn).toHaveBeenCalled();
  });

  it('loads PR event payloads and handles missing or invalid JSON cleanly', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pr-risk-evt-'));
    tempDirs.push(dir);

    expect(loadPullRequestEvent()).toBeNull();

    const validPath = join(dir, 'event.json');
    writeFileSync(validPath, JSON.stringify({ pull_request: { number: 7 } }));
    process.env.GITHUB_EVENT_PATH = validPath;
    expect(loadPullRequestEvent()).toEqual({ pull_request: { number: 7 } });

    const invalidPath = join(dir, 'bad.json');
    writeFileSync(invalidPath, '{broken');
    process.env.GITHUB_EVENT_PATH = invalidPath;
    expect(loadPullRequestEvent()).toBeNull();
    expect(console.warn).toHaveBeenCalled();
  });

  it('computes PR diff range, falls back to HEAD~1..HEAD, and throws a helpful error if git diff fails', () => {
    const repo = createTempRepo([{ 'a.txt': 'v1\n' }, { 'a.txt': 'v2\n' }]);
    tempDirs.push(repo.dir);
    process.chdir(repo.dir);

    const rangeDiff = getDiff({
      pull_request: { number: 1, base: { sha: repo.shas[0] }, head: { sha: repo.shas[1] } },
    });
    expect(rangeDiff).toContain('+v2');

    const fallbackDiff = getDiff({
      pull_request: { number: 1, base: { sha: '0000000' }, head: { sha: '1111111' } },
    });
    expect(fallbackDiff).toContain('+v2');
    expect(console.warn).toHaveBeenCalled();

    const singleCommitRepo = createTempRepo([{ 'only.txt': 'hello\n' }]);
    tempDirs.push(singleCommitRepo.dir);
    process.chdir(singleCommitRepo.dir);
    expect(() => getDiff(null)).toThrow(/fetch-depth: 0/);
  });

  it('redacts secrets in optional AI summary prompts and never throws on HTTP errors or timeouts', async () => {
    const stripeKey = ['sk', 'live', '51N9xK2eZvKYlo2C08x9QpLmT4vR'].join('_');
    const result = scoreDiff(
      ['diff --git a/cfg.ts b/cfg.ts', '@@ -1,0 +1,1 @@', `+const k = "${stripeKey}";`].join('\n'),
    );

    expect(await generateOptionalAiSummary(result)).toBeNull();

    process.env.GEMINI_API_KEY = 'test-key';
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      const body = String(init.body);
      expect(body).not.toContain(stripeKey);
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '  Key leak detected; rotate immediately.  ' }] } }],
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    expect(await generateOptionalAiSummary(result)).toBe('Key leak detected; rotate immediately.');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('bad', { status: 503 })));
    expect(await generateOptionalAiSummary(result)).toBeNull();

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      ),
    );
    expect(await generateOptionalAiSummary(result, 15)).toBeNull();
  });

  it('paginates PR comment lookup, updates existing comments, creates new ones, and reports API errors clearly', async () => {
    const headers = { Authorization: 'Bearer tok' };
    const page1 = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, body: 'other' }));
    const page2 = [{ id: 105, body: `${REPORT_MARKER}\nold` }];

    const paginatedFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(page1), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(page2), { status: 200 }));
    vi.stubGlobal('fetch', paginatedFetch);
    expect(await findExistingCommentId('owner/repo', 12, headers)).toBe(105);
    expect(paginatedFetch).toHaveBeenCalledTimes(2);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify([{ id: 1, body: 'unrelated' }]), { status: 200 })),
    );
    expect(await findExistingCommentId('owner/repo', 12, headers)).toBeNull();

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Forbidden', { status: 403 })));
    await expect(findExistingCommentId('owner/repo', 12, headers)).rejects.toThrow(/HTTP 403.*Forbidden/);

    // Skips cleanly when token or repository is missing
    await upsertPrComment(12, 'body', '');
    await upsertPrComment(12, 'body', 'tok');
    expect(console.warn).toHaveBeenCalledTimes(2);

    process.env.GITHUB_REPOSITORY = 'owner/repo';

    // Update existing comment via PATCH
    const updateFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: 77, body: REPORT_MARKER }]), { status: 200 }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', updateFetch);
    await upsertPrComment(12, 'updated report', 'tok');
    expect(updateFetch).toHaveBeenNthCalledWith(
      2,
      'https://api.github.com/repos/owner/repo/issues/comments/77',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ body: `${REPORT_MARKER}\nupdated report` }),
      }),
    );

    // Create new comment via POST without double-prepending marker
    const createFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 88 }), { status: 201 }));
    vi.stubGlobal('fetch', createFetch);
    await upsertPrComment(12, `${REPORT_MARKER}\nnew report`, 'tok');
    expect(createFetch).toHaveBeenNthCalledWith(
      2,
      'https://api.github.com/repos/owner/repo/issues/12/comments',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ body: `${REPORT_MARKER}\nnew report` }),
      }),
    );

    // PATCH and POST failures include HTTP details
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response(JSON.stringify([{ id: 77, body: REPORT_MARKER }]), { status: 200 }))
        .mockResolvedValueOnce(new Response('Denied', { status: 403 })),
    );
    await expect(upsertPrComment(12, 'body', 'tok')).rejects.toThrow(/HTTP 403.*Denied/);

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
        .mockResolvedValueOnce(new Response('Rate limited', { status: 429 })),
    );
    await expect(upsertPrComment(12, 'body', 'tok')).rejects.toThrow(/HTTP 429.*Rate limited/);
  });

  it('writes heredoc outputs and skips when GITHUB_OUTPUT is unset', () => {
    writeOutputs({ score: '10' });
    const dir = mkdtempSync(join(tmpdir(), 'pr-risk-out-'));
    tempDirs.push(dir);
    const outFile = join(dir, 'outputs.txt');
    process.env.GITHUB_OUTPUT = outFile;

    writeOutputs({ 'findings-count': '2', score: '45' });
    const content = readFileSync(outFile, 'utf8');
    expect(content).toContain('findings-count<<EOF_FINDINGS_COUNT\n2\nEOF_FINDINGS_COUNT');
    expect(content).toContain('score<<EOF_SCORE\n45\nEOF_SCORE');
  });

  it('runs end-to-end respecting .pr-risk.json precedence, optional AI summary, outputs, step summary, and comment token input', async () => {
    const repo = createTempRepo([
      { '.pr-risk.json': JSON.stringify({ failAbove: 10 }), 'README.md': 'v1\n' },
      {
        '.pr-risk.json': JSON.stringify({ failAbove: 10 }),
        'migrations/001.sql': 'CREATE INDEX idx_a ON a (b);\n',
      },
    ]);
    tempDirs.push(repo.dir);
    process.chdir(repo.dir);

    const eventPath = join(repo.dir, 'event.json');
    const outPath = join(repo.dir, 'out.txt');
    const summaryPath = join(repo.dir, 'summary.md');
    writeFileSync(
      eventPath,
      JSON.stringify({ pull_request: { number: 9, base: { sha: repo.shas[0] }, head: { sha: repo.shas[1] } } }),
    );

    process.env.GITHUB_EVENT_PATH = eventPath;
    process.env.GITHUB_OUTPUT = outPath;
    process.env.GITHUB_STEP_SUMMARY = summaryPath;
    process.env.GITHUB_REPOSITORY = 'owner/repo';
    process.env.INPUT_GITHUB_TOKEN = 'input-token';
    process.env.INPUT_AI_SUMMARY = 'true';
    process.env.GEMINI_API_KEY = 'fake-key';

    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'AI summary line.' }] } }] }),
          { status: 200 },
        );
      }
      if (url.includes('/comments?')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(JSON.stringify({ id: 501 }), { status: 201 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await runAction();

    expect(process.exitCode).toBe(1); // migration finding exceeds failAbove=10
    expect(readFileSync(outPath, 'utf8')).toContain('blocked<<EOF_BLOCKED\ntrue\nEOF_BLOCKED');
    expect(readFileSync(outPath, 'utf8')).toContain('Optional AI Summary');
    expect(readFileSync(summaryPath, 'utf8')).toContain('AI summary line.');
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/issues/9/comments'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer input-token' }),
      }),
    );

    // Explicit fail-above input overrides .pr-risk.json and missing PR number skips comment cleanly
    process.exitCode = undefined;
    process.env.INPUT_FAIL_ABOVE = '100';
    process.env.INPUT_AI_SUMMARY = 'false';
    writeFileSync(eventPath, JSON.stringify({}));
    await runAction();
    expect(process.exitCode).toBeUndefined();
    expect(console.log).toHaveBeenCalledWith('Skipping PR comment: event payload has no pull request number.');
  });
});
