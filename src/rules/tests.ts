import type { DiffFile, Finding, ParsedDiff, RuleDefinition, StackAdapter } from '../types';

export const TEST_RULES: RuleDefinition[] = [
  {
    rule: 'TEST-COV-001',
    category: 'tests',
    title: 'Production source changed without test diff',
    points: 23,
    severity: 'medium',
    summary: 'Flags API/route/controller changes (+23) or general service/lib changes (+15) lacking matching test files.',
  },
  {
    rule: 'TEST-COV-002',
    category: 'tests',
    title: 'New branching or error path without unit tests',
    points: 10,
    severity: 'high',
    summary: 'Detects newly added conditionals or thrown exceptions in untested production diffs.',
  },
  {
    rule: 'TEST-COV-003',
    category: 'tests',
    title: 'Test cases skipped or disabled',
    points: 8,
    severity: 'medium',
    summary: 'Flags newly added .skip(), xit(), or pytest.mark.skip directives in test suites.',
  },
];

function isTestFile(path: string, adapter: StackAdapter): boolean {
  const lower = path.toLowerCase();
  if (/(^|\/)(tests?|specs?|__tests__)\//.test(lower)) return true;
  if (/\.(test|spec)\.[a-z0-9]+$/.test(lower)) return true;
  if (lower.endsWith('_test.go') || lower.endsWith('test.php')) return true;
  if (adapter === 'python' && /(^|\/)test_[^/]+\.py$/.test(lower)) return true;
  if (adapter === 'laravel' && /(^|\/)(feature|unit)\/.*\.php$/.test(lower)) return true;
  if (/(^|\/)test_[^/]+\.py$/.test(lower)) return true;
  return false;
}

function isProductionSourceFile(path: string, adapter: StackAdapter): boolean {
  if (isTestFile(path, adapter)) return false;
  const lower = path.toLowerCase();

  // Exclude docs, config, lockfiles, migrations, styles
  if (
    lower.endsWith('.md') ||
    lower.endsWith('.sql') ||
    lower.endsWith('.json') ||
    lower.endsWith('.yml') ||
    lower.endsWith('.yaml') ||
    lower.endsWith('.css') ||
    lower.endsWith('.lock') ||
    /(^|\/)(config|docs|\.github|migrations?)\//.test(lower)
  ) {
    return false;
  }

  return /(^|\/)(src|app|lib|services?|controllers?|routes?|handlers?|models?|pages?)\//.test(lower);
}

function isCriticalSurface(file: DiffFile): boolean {
  return /(^|\/)(api|routes?|controllers?|handlers?)\//i.test(file.path);
}

const BRANCHING_OR_THROW_RE = /\b(?:if\s*\(|else\s+if\s*\(|switch\s*\(|throw\s+new\s+|raise\s+\w+Error|throw\s+new\s+\\)/;
const SKIPPED_TEST_RE = /\b(?:it\.skip|test\.skip|describe\.skip|xit|xdescribe|pytest\.mark\.skip|markTestSkipped)\s*\(/;

export function evaluateTestRules(parsed: ParsedDiff, adapter: StackAdapter): Finding[] {
  const findings: Finding[] = [];

  const testFiles = parsed.files.filter((f) => isTestFile(f.path, adapter));
  const productionFiles = parsed.files.filter((f) => isProductionSourceFile(f.path, adapter));

  // Always check for newly skipped tests even when tests are present.
  for (const tf of testFiles) {
    for (const added of tf.addedLines) {
      if (SKIPPED_TEST_RE.test(added.content)) {
        findings.push({
          id: `test-cov-003-${tf.path}-${added.lineNumber}`,
          rule: 'TEST-COV-003',
          category: 'tests',
          severity: 'medium',
          tone: 'medium',
          points: 8,
          title: 'Test case skipped or disabled in diff',
          file: tf.path,
          line: added.lineNumber,
          detail: `Added skipped test marker "${added.content.trim().slice(0, 64)}" which reduces regression coverage.`,
          recommendation: 'Fix the failing assertion or document a tracked issue instead of committing a skipped test.',
        });
        break;
      }
    }
  }

  if (productionFiles.length === 0 || testFiles.length > 0) {
    return findings;
  }

  const primaryFile = productionFiles.find((f) => isCriticalSurface(f)) ?? productionFiles[0];
  const critical = isCriticalSurface(primaryFile);
  const firstAddedLine = primaryFile.addedLines[0]?.lineNumber ?? primaryFile.removedLines[0]?.lineNumber ?? null;

  findings.push({
    id: `test-cov-001-${primaryFile.path}`,
    rule: 'TEST-COV-001',
    category: 'tests',
    severity: critical ? 'medium' : 'medium',
    tone: 'medium',
    points: critical ? 23 : 15,
    title: critical
      ? 'Modified API handler without accompanying test diff'
      : 'Production service modified without accompanying test diff',
    file: primaryFile.path,
    line: firstAddedLine,
    detail: `${primaryFile.path} changed ${primaryFile.additions} added and ${primaryFile.deletions} removed lines, with 0 matching test files updated in this PR.`,
    recommendation: 'Add or update a targeted unit or integration test covering the changed code paths.',
  });

  // Check for newly added branching or error throw paths without test updates.
  for (const file of productionFiles) {
    const branchMatch = file.addedLines.find((l) => BRANCHING_OR_THROW_RE.test(l.content));
    if (branchMatch) {
      findings.push({
        id: `test-cov-002-${file.path}-${branchMatch.lineNumber}`,
        rule: 'TEST-COV-002',
        category: 'tests',
        severity: 'high',
        tone: 'high',
        points: 10,
        title: 'New branching or error path without unit tests',
        file: file.path,
        line: branchMatch.lineNumber,
        detail: `Added conditional or error handling "${branchMatch.content.trim().slice(0, 72)}" without verifying both happy and failure paths in tests.`,
        recommendation: 'Add assertions covering the new branch condition and any thrown exception.',
      });
      break;
    }
  }

  return findings;
}
