import { formatFileLocation } from './diffParser';
import type { ScanResult, WizardConfig } from './types';

export const REPORT_MARKER = '<!-- pr-risk-scorer -->';

function gateSummary(score: number, threshold: number): string {
  return score >= threshold
    ? `Merge Blocked (score ≥ ${threshold})`
    : `Merge Allowed (score < ${threshold})`;
}

export function formatScorecardMarkdown(result: ScanResult, threshold: number): string {
  const gateText = gateSummary(result.score, threshold);
  const ignoredNote = result.ignoredFiles > 0 ? ` · **Ignored:** ${result.ignoredFiles}` : '';

  const lines: string[] = [
    REPORT_MARKER,
    `### PR Risk Scorecard: ${result.score}/100 — ${result.label}`,
    '',
    `**Merge gate:** ${gateText}  `,
    `**Adapter:** \`${result.adapter}\` · **Files:** ${result.summary}${ignoredNote} · **LLM calls:** 0`,
  ];

  if (result.escalation) {
    lines.push(
      `> **Note:** Base weighted score ${result.escalation.baseScore}/100 escalated to ${result.escalation.escalatedScore}/100 — ${result.escalation.reason}.`,
    );
  }

  lines.push(
    '',
    '| Category | Score | Weight | Findings |',
    '| :--- | ---: | ---: | ---: |',
    ...result.breakdown.map(
      (b) => `| ${b.label} | ${b.score} | ${b.max} | ${b.findingCount} |`,
    ),
    '',
  );

  if (result.findings.length === 0) {
    lines.push('No deterministic risk rules triggered.');
  } else {
    lines.push('#### Deterministic Findings', '');
    for (const f of result.findings) {
      const location = formatFileLocation(f.file, f.line);
      lines.push(
        `- **[+${f.points} pts]** \`${f.rule}\` (\`${location}\`) — **${f.title}**`,
        `  - ${f.detail}`,
        `  - *Recommendation:* ${f.recommendation}`,
      );
    }
  }

  return lines.join('\n');
}

export function formatStepSummaryMarkdown(result: ScanResult, threshold: number): string {
  const gateText = gateSummary(result.score, threshold);
  const ignoredNote = result.ignoredFiles > 0 ? ` (${result.ignoredFiles} ignored)` : '';

  const lines: string[] = [
    `## PR Risk Scorer: ${result.score}/100 — ${result.label}`,
    '',
    `**Gate:** ${gateText} | **Findings:** ${result.findings.length} | **Files:** ${result.summary}${ignoredNote} | **Adapter:** \`${result.adapter}\``,
  ];

  if (result.escalation) {
    lines.push(
      `> Base score ${result.escalation.baseScore}/100 escalated to ${result.escalation.escalatedScore}/100 (${result.escalation.reason}).`,
    );
  }

  lines.push(
    '',
    '| Category | Score | Weight | Findings |',
    '| :--- | ---: | ---: | ---: |',
    ...result.breakdown.map(
      (b) => `| ${b.label} | ${b.score} | ${b.max} | ${b.findingCount} |`,
    ),
  );

  return lines.join('\n');
}

export function generateWorkflowYaml(config: WizardConfig): string {
  const lines = [
    'name: PR Risk Scorer',
    'on:',
    '  pull_request:',
    '    types: [opened, synchronize, reopened]',
    '',
    'permissions:',
    '  contents: read',
    '  pull-requests: write',
    '',
    'jobs:',
    '  risk-score:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/checkout@v7',
    '      - uses: matakltm-code/pr-risk-scorer@v1',
    '        with:',
    '          github-token: ${{ secrets.GITHUB_TOKEN }}',
    `          adapter: ${config.adapter}`,
    `          fail-above: ${config.threshold}`,
    '          comment-on-pr: true',
    `          ai-summary: ${config.aiSummary ? 'true' : 'false'}`,
  ];

  if (config.aiSummary) {
    lines.push(
      '        env:',
      '          GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}',
    );
  }

  return lines.join('\n');
}
