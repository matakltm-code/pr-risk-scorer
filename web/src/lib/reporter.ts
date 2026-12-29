import { formatFileLocation } from './diffParser';
import type { ScanResult, WizardConfig } from './types';

export function formatScorecardMarkdown(result: ScanResult, threshold: number): string {
  const blocked = result.score >= threshold;
  const gateText = blocked
    ? `Merge Blocked (score ≥ ${threshold})`
    : `Merge Allowed (score < ${threshold})`;

  const lines: string[] = [
    `### PR Risk Scorecard: ${result.score}/100 — ${result.label}`,
    '',
    `**Merge gate:** ${gateText}  `,
    `**Adapter:** \`${result.adapter}\` · **Files:** ${result.summary} · **LLM calls:** 0`,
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
    '      - uses: actions/checkout@v4',
    '      - uses: matakltm-code/pr-risk-scorer@v1',
    '        with:',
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
