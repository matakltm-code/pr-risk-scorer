import { describe, expect, it } from 'vitest';
import {
  REPORT_MARKER,
  formatScorecardMarkdown,
  formatStepSummaryMarkdown,
  generateWorkflowYaml,
} from '../src/reporter';
import { scoreDiff } from '../src/scorer';
import { PRESET_SAMPLES } from '../web/src/lib/presets';
import { scoreDiff as webScoreDiff } from '../web/src/lib/scorer';

describe('scoreDiff', () => {
  it('computes accurate category sums matching every preset finding and stays in sync with web/src/lib', () => {
    for (const preset of PRESET_SAMPLES) {
      const actionResult = scoreDiff(preset.diff, 'generic');
      const webResult = webScoreDiff(preset.diff, 'generic');

      expect(actionResult.score).toBe(webResult.score);
      expect(actionResult.baseScore).toBe(webResult.baseScore);
      expect(actionResult.label).toBe(webResult.label);
      expect(actionResult.ignoredFiles).toBe(webResult.ignoredFiles);
      expect(actionResult.breakdown).toEqual(webResult.breakdown);

      for (const b of actionResult.breakdown) {
        const expected = Math.min(
          b.max,
          actionResult.findings
            .filter((f) => f.category === b.id)
            .reduce((sum, f) => sum + f.points, 0),
        );
        expect(b.score).toBe(expected);
      }
    }
  });

  it('skips binary files, lockfiles, and custom ignore globs while tracking ignoredFiles', () => {
    const singleKey = ['sk', 'live', '51N9xK2eZvKYlo2C08x9QpLmT4vR'].join('_');
    const diff = [
      'diff --git a/package-lock.json b/package-lock.json',
      '@@ -1,0 +1,1 @@',
      `+"integrity": "${singleKey}",`,
      'diff --git a/assets/logo.png b/assets/logo.png',
      'Binary files a/assets/logo.png and b/assets/logo.png differ',
      'diff --git a/generated/schema.ts b/generated/schema.ts',
      '@@ -1,0 +1,1 @@',
      '+ALTER TABLE users DROP COLUMN old_col;',
      'diff --git a/src/app.ts b/src/app.ts',
      '@@ -1,0 +1,1 @@',
      '+export const ok = true;',
      'diff --git a/src/app.test.ts b/src/app.test.ts',
      '@@ -1,0 +1,1 @@',
      '+export const okTest = true;',
    ].join('\n');

    const result = scoreDiff(diff, 'generic', { ignore: ['generated/**'] });
    expect(result.filesChanged).toBe(5);
    expect(result.ignoredFiles).toBe(3);
    expect(result.findings).toHaveLength(0);
    expect(result.score).toBe(0);
  });

  it('applies valid category weight overrides and falls back cleanly on invalid values', () => {
    const diff = [
      'diff --git a/migrations/01.sql b/migrations/01.sql',
      '@@ -1,0 +1,1 @@',
      '+ALTER TABLE orders DROP COLUMN legacy_ref;',
    ].join('\n');

    const custom = scoreDiff(diff, 'generic', {
      weights: { migrations: 10, tests: -5, secrets: Number.NaN, apiContracts: 0 },
    });
    const mig = custom.breakdown.find((b) => b.id === 'migrations')!;
    const tests = custom.breakdown.find((b) => b.id === 'tests')!;
    const secrets = custom.breakdown.find((b) => b.id === 'secrets')!;
    const api = custom.breakdown.find((b) => b.id === 'apiContracts')!;
    expect(mig.max).toBe(10);
    expect(mig.score).toBe(10);
    expect(tests.max).toBe(25);
    expect(secrets.max).toBe(20);
    expect(api.max).toBe(0);
  });

  it('escalates single critical secret leak to floor 85 and two+ critical leaks to floor 92', () => {
    const singleKey = ['sk', 'live', '51N9xK2eZvKYlo2C08x9QpLmT4vR'].join('_');
    const singleDiff = [
      'diff --git a/config/stripe.ts b/config/stripe.ts',
      '@@ -1,0 +1,1 @@',
      `+apiKey: "${singleKey}",`,
    ].join('\n');
    const singleResult = scoreDiff(singleDiff, 'generic');
    expect(singleResult.baseScore).toBe(12);
    expect(singleResult.score).toBe(85);
    expect(singleResult.escalation?.reason).toContain('live secret detected');

    const webhookKey = ['whsec', '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d'].join('_');
    const doubleDiff = [
      'diff --git a/config/stripe.ts b/config/stripe.ts',
      '@@ -1,0 +1,2 @@',
      `+apiKey: "${singleKey}",`,
      `+webhookSecret: "${webhookKey}",`,
    ].join('\n');
    const doubleResult = scoreDiff(doubleDiff, 'generic');
    expect(doubleResult.baseScore).toBe(20);
    expect(doubleResult.score).toBe(92);
    expect(doubleResult.escalation?.reason).toContain('2 live secrets detected');
  });

  it('does not downgrade baseScore when baseScore already meets or exceeds critical floor', () => {
    const singleKey = ['sk', 'live', '51N9xK2eZvKYlo2C08x9QpLmT4vR'].join('_');
    const combinedDiff = [
      'diff --git a/migrations/01.sql b/migrations/01.sql',
      '@@ -1,0 +1,2 @@',
      '+CREATE INDEX idx_a ON a (b);',
      '+ALTER TABLE a DROP COLUMN c;',
      'diff --git a/src/api/orders.ts b/src/api/orders.ts',
      '@@ -1,2 +1,1 @@',
      `-apiKey: "${singleKey}",`,
      '+apiKey: "' + singleKey + '",',
      '-removedField: old,',
    ].join('\n');
    const result = scoreDiff(combinedDiff, 'generic');
    expect(result.baseScore).toBe(90);
    expect(result.score).toBe(90);
    expect(result.escalation).toBeNull();
  });

  it('handles medium category tone (0.35–0.69) and low category tone (<0.35) cleanly', () => {
    const mediumMigration = [
      'diff --git a/migrations/01.sql b/migrations/01.sql',
      '@@ -1,0 +1,1 @@',
      '+ALTER TABLE orders DROP COLUMN legacy_ref;',
    ].join('\n');
    const res = scoreDiff(mediumMigration);
    const mig = res.breakdown.find((b) => b.id === 'migrations')!;
    expect(mig.score).toBe(15); // 15/35 = 42.8% => medium
    expect(mig.tone).toBe('medium');

    const lowMigration = [
      'diff --git a/migrations/02.sql b/migrations/02.sql',
      '@@ -1,0 +1,1 @@',
      '+ALTER TABLE orders ADD COLUMN org_id uuid REFERENCES orgs(id);',
    ].join('\n');
    const lowRes = scoreDiff(lowMigration);
    const lowMig = lowRes.breakdown.find((b) => b.id === 'migrations')!;
    expect(lowMig.score).toBe(10); // 10/35 = 28.6% => low
    expect(lowMig.tone).toBe('low');
  });

  it('sorts findings by severity then points', () => {
    const diff = [
      'diff --git a/migrations/01.sql b/migrations/01.sql',
      '@@ -1,0 +1,2 @@',
      '+ALTER TABLE orders DROP COLUMN old_col;',
      '+CREATE INDEX idx_orders_x ON orders (x);',
      'diff --git a/src/api/orders.ts b/src/api/orders.ts',
      '@@ -1,1 +1,1 @@',
      '+export function list() {}',
      '-oldKey: 1,',
    ].join('\n');
    const res = scoreDiff(diff);
    expect(res.findings[0].points).toBeGreaterThanOrEqual(res.findings[1].points);
  });
});

describe('reporter', () => {
  it('formats Markdown and Step Summary for clean, blocked, ignored, and escalated scorecards', () => {
    const clean = scoreDiff('');
    const cleanMd = formatScorecardMarkdown(clean, 70);
    expect(cleanMd.startsWith(REPORT_MARKER)).toBe(true);
    expect(cleanMd).toContain('Merge Allowed (score < 70)');
    expect(cleanMd).toContain('No deterministic risk rules triggered.');
    expect(cleanMd).not.toContain('**Ignored:**');

    const cleanSummary = formatStepSummaryMarkdown(clean, 70);
    expect(cleanSummary).toContain('## PR Risk Scorer: 0/100 — Low Risk');
    expect(cleanSummary).not.toContain('ignored)');

    const singleKey = ['sk', 'live', '51N9xK2eZvKYlo2C08x9QpLmT4vR'].join('_');
    const secretDiff = [
      'diff --git a/package-lock.json b/package-lock.json',
      '@@ -1,0 +1,1 @@',
      '+{}',
      'diff --git a/config/s.ts b/config/s.ts',
      '@@ -1,0 +1,1 @@',
      `+k: "${singleKey}",`,
    ].join('\n');
    const escalated = scoreDiff(secretDiff);
    const escMd = formatScorecardMarkdown(escalated, 70);
    expect(escMd).toContain('Merge Blocked (score ≥ 70)');
    expect(escMd).toContain('**Ignored:** 1');
    expect(escMd).toContain('Base weighted score 12/100 escalated to 85/100');
    expect(escMd).toContain('Deterministic Findings');

    const escSummary = formatStepSummaryMarkdown(escalated, 70);
    expect(escSummary).toContain('(1 ignored)');
    expect(escSummary).toContain('Base score 12/100 escalated to 85/100');
  });

  it('generates least-privilege GitHub workflow YAML with optional GEMINI_API_KEY only when enabled', () => {
    const off = generateWorkflowYaml({ adapter: 'typescript', threshold: 70, aiSummary: false });
    expect(off).toContain('contents: read');
    expect(off).toContain('pull-requests: write');
    expect(off).toContain('uses: matakltm-code/pr-risk-scorer@v1');
    expect(off).toContain('github-token: ${{ secrets.GITHUB_TOKEN }}');
    expect(off).toContain('ai-summary: false');
    expect(off).not.toContain('GEMINI_API_KEY');

    const on = generateWorkflowYaml({ adapter: 'laravel', threshold: 60, aiSummary: true });
    expect(on).toContain('ai-summary: true');
    expect(on).toContain('GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}');
  });
});
