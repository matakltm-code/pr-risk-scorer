import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { REPORT_MARKER, formatScorecardMarkdown, formatStepSummaryMarkdown } from './reporter';
import { redactSecrets } from './rules/secrets';
import { scoreDiff } from './scorer';
import type { CategoryWeights, RepoConfig, RiskCategory, ScanResult, StackAdapter } from './types';

const VALID_ADAPTERS = new Set<StackAdapter>(['generic', 'typescript', 'laravel', 'python']);
const VALID_CATEGORIES: readonly RiskCategory[] = ['migrations', 'tests', 'secrets', 'apiContracts'];
const AI_SUMMARY_TIMEOUT_MS = 8000;

interface PullRequestEvent {
  number?: number;
  pull_request?: {
    number: number;
    base?: { sha?: string };
    head?: { sha?: string };
  };
}

function readInput(name: string, fallback: string): string {
  const key = `INPUT_${name.toUpperCase().replace(/-/g, '_')}`;
  const value = process.env[key];
  return value && value.trim().length > 0 ? value.trim() : fallback;
}

function parseAdapter(raw: string): StackAdapter {
  const normalized = raw.toLowerCase() as StackAdapter;
  return VALID_ADAPTERS.has(normalized) ? normalized : 'generic';
}

function parseThreshold(raw: string): number {
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) return 70;
  return Math.max(0, Math.min(100, parsed));
}

function loadRepoConfig(configPath: string): RepoConfig {
  if (!existsSync(configPath)) return {};
  try {
    const raw = JSON.parse(readFileSync(configPath, 'utf8')) as Record<string, unknown>;
    const config: RepoConfig = {};

    if (typeof raw.failAbove === 'number' && Number.isFinite(raw.failAbove)) {
      config.failAbove = Math.max(0, Math.min(100, Math.round(raw.failAbove)));
    }

    if (raw.weights && typeof raw.weights === 'object' && !Array.isArray(raw.weights)) {
      const weights: CategoryWeights = {};
      const rawWeights = raw.weights as Record<string, unknown>;
      for (const category of VALID_CATEGORIES) {
        const value = rawWeights[category];
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
          weights[category] = Math.round(value);
        }
      }
      config.weights = weights;
    }

    if (Array.isArray(raw.ignore)) {
      config.ignore = raw.ignore.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    }

    return config;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`Ignoring invalid config at ${configPath}: ${message}`);
    return {};
  }
}

function loadPullRequestEvent(): PullRequestEvent | null {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath || !existsSync(eventPath)) return null;
  try {
    return JSON.parse(readFileSync(eventPath, 'utf8')) as PullRequestEvent;
  } catch {
    return null;
  }
}

function getDiff(event: PullRequestEvent | null): string {
  const baseSha = event?.pull_request?.base?.sha;
  const headSha = event?.pull_request?.head?.sha;

  if (baseSha && headSha) {
    return execFileSync('git', ['diff', '--unified=3', `${baseSha}...${headSha}`], {
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
    });
  }

  return execFileSync('git', ['diff', '--unified=3', 'HEAD~1', 'HEAD'], {
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
}

async function generateOptionalAiSummary(result: ScanResult): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const summaryPrompt = [
    'Write a concise 2-sentence engineering summary of these deterministic PR risk findings.',
    'Do not change or contradict the score.',
    `Score: ${result.score}/100 (${result.label})`,
    ...result.findings.map((f) => {
      const location = redactSecrets(`${f.file}${f.line ? `:${f.line}` : ''}`);
      const title = redactSecrets(f.title);
      const detail = redactSecrets(f.detail);
      return `- ${f.rule} (${location}): ${title} — ${detail}`;
    }),
  ].join('\n');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_SUMMARY_TIMEOUT_MS);

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: summaryPrompt }] }],
          generationConfig: { maxOutputTokens: 160, temperature: 0.2 },
        }),
        signal: controller.signal,
      },
    );
    if (!response.ok) {
      console.warn(`Optional AI summary skipped (HTTP ${response.status}).`);
      return null;
    }
    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return text || null;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`Optional AI summary skipped: ${message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function findExistingCommentId(
  repo: string,
  prNumber: number,
  headers: Record<string, string>,
): Promise<number | null> {
  let page = 1;

  while (true) {
    const listUrl = `https://api.github.com/repos/${repo}/issues/${prNumber}/comments?per_page=100&page=${page}`;
    const existingRes = await fetch(listUrl, { headers });
    if (!existingRes.ok) {
      throw new Error(`Failed to list PR comments (${existingRes.status})`);
    }

    const comments = (await existingRes.json()) as Array<{ id: number; body?: string }>;
    const existing = comments.find((c) => c.body?.includes(REPORT_MARKER));
    if (existing) return existing.id;
    if (comments.length < 100) return null;
    page += 1;
  }
}

async function upsertPrComment(prNumber: number, body: string): Promise<void> {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo) return;

  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const markedBody = body.includes(REPORT_MARKER) ? body : `${REPORT_MARKER}\n${body}`;
  const existingId = await findExistingCommentId(repo, prNumber, headers);

  if (existingId !== null) {
    const updateUrl = `https://api.github.com/repos/${repo}/issues/comments/${existingId}`;
    const res = await fetch(updateUrl, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ body: markedBody }),
    });
    if (!res.ok) throw new Error(`Failed to update PR comment (${res.status})`);
    return;
  }

  const createUrl = `https://api.github.com/repos/${repo}/issues/${prNumber}/comments`;
  const res = await fetch(createUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ body: markedBody }),
  });
  if (!res.ok) throw new Error(`Failed to create PR comment (${res.status})`);
}

function writeOutputs(outputs: Record<string, string>): void {
  const outputFile = process.env.GITHUB_OUTPUT;
  if (!outputFile) return;
  for (const [key, value] of Object.entries(outputs)) {
    const delimiter = `EOF_${key.toUpperCase().replace(/-/g, '_')}`;
    appendFileSync(outputFile, `${key}<<${delimiter}\n${value}\n${delimiter}\n`, 'utf8');
  }
}

async function run(): Promise<void> {
  const adapter = parseAdapter(readInput('adapter', 'generic'));
  const configPath = readInput('config-path', '.pr-risk.json');
  const config = loadRepoConfig(configPath);
  const explicitThreshold = process.env.INPUT_FAIL_ABOVE?.trim();
  const threshold = explicitThreshold ? parseThreshold(explicitThreshold) : (config.failAbove ?? 70);
  const shouldComment = readInput('comment-on-pr', 'true').toLowerCase() === 'true';
  const useAiSummary = readInput('ai-summary', 'false').toLowerCase() === 'true';

  const event = loadPullRequestEvent();
  const diff = getDiff(event);
  const result = scoreDiff(diff, adapter, {
    weights: config.weights,
    ignore: config.ignore,
  });
  const blocked = result.score >= threshold;

  let markdown = formatScorecardMarkdown(result, threshold);
  let stepSummary = formatStepSummaryMarkdown(result, threshold);

  if (useAiSummary) {
    const aiSummary = await generateOptionalAiSummary(result);
    if (aiSummary) {
      markdown = `${markdown}\n\n#### Optional AI Summary\n\n${aiSummary}`;
      stepSummary = `${stepSummary}\n\n#### Optional AI Summary\n\n${aiSummary}`;
    }
  }

  writeOutputs({
    score: String(result.score),
    'risk-level': result.label,
    blocked: String(blocked),
    'findings-count': String(result.findings.length),
    markdown,
  });

  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${stepSummary}\n`, 'utf8');
  }

  const prNumber = event?.pull_request?.number ?? event?.number;
  if (shouldComment && prNumber) {
    await upsertPrComment(prNumber, markdown);
  }

  console.log(markdown);

  if (blocked) {
    process.exitCode = 1;
  }
}

run().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`PR Risk Scorer failed: ${message}`);
  process.exitCode = 1;
});
