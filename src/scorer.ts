import { DEFAULT_IGNORE_PATTERNS, parseUnifiedDiff, shouldIgnorePath } from './diffParser';
import {
  CATEGORY_CONFIG,
  CATEGORY_ORDER,
  evaluateApiContractRules,
  evaluateMigrationRules,
  evaluateSecretRules,
  evaluateTestRules,
} from './rules';
import type {
  CategoryBreakdown,
  CategoryWeights,
  Finding,
  ParsedDiff,
  RiskCategory,
  RiskTone,
  ScanResult,
  ScoreEscalation,
  ScoreOptions,
  StackAdapter,
} from './types';

function categoryTone(score: number, max: number): RiskTone {
  if (score === 0 || max === 0) return 'low';
  const ratio = score / max;
  if (ratio >= 0.7) return 'high';
  if (ratio >= 0.35) return 'medium';
  return 'low';
}

function overallTone(score: number): RiskTone {
  if (score >= 70) return 'high';
  if (score >= 40) return 'medium';
  return 'low';
}

function overallLabel(tone: RiskTone): 'Low Risk' | 'Medium Risk' | 'High Risk' {
  if (tone === 'high') return 'High Risk';
  if (tone === 'medium') return 'Medium Risk';
  return 'Low Risk';
}

function resolveSingleWeight(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return Math.round(value);
}

function resolveWeights(overrides?: CategoryWeights): Record<RiskCategory, number> {
  return {
    migrations: resolveSingleWeight(overrides?.migrations, CATEGORY_CONFIG.migrations.max),
    tests: resolveSingleWeight(overrides?.tests, CATEGORY_CONFIG.tests.max),
    secrets: resolveSingleWeight(overrides?.secrets, CATEGORY_CONFIG.secrets.max),
    apiContracts: resolveSingleWeight(overrides?.apiContracts, CATEGORY_CONFIG.apiContracts.max),
  };
}

function sortFindings(findings: Finding[]): Finding[] {
  const severityRank: Record<Finding['severity'], number> = {
    critical: 4,
    high: 3,
    medium: 2,
    low: 1,
  };
  return [...findings].sort((a, b) => {
    const rankDiff = severityRank[b.severity] - severityRank[a.severity];
    if (rankDiff !== 0) return rankDiff;
    return b.points - a.points;
  });
}

export function scoreDiff(
  rawDiff: string,
  adapter: StackAdapter = 'generic',
  options?: ScoreOptions,
): ScanResult {
  const start = performance.now();
  const parsed = parseUnifiedDiff(rawDiff);
  const weights = resolveWeights(options?.weights);
  const ignorePatterns = options?.ignore
    ? [...DEFAULT_IGNORE_PATTERNS, ...options.ignore]
    : DEFAULT_IGNORE_PATTERNS;

  const scannableFiles = parsed.files.filter(
    (file) => !file.isBinary && !shouldIgnorePath(file.path, ignorePatterns),
  );
  const ignoredFiles = parsed.files.length - scannableFiles.length;
  const scannableDiff: ParsedDiff = {
    files: scannableFiles,
    totalAdditions: scannableFiles.reduce((acc, f) => acc + f.additions, 0),
    totalDeletions: scannableFiles.reduce((acc, f) => acc + f.deletions, 0),
    summary: parsed.summary,
  };

  const rawFindings: Finding[] = [
    ...evaluateMigrationRules(scannableDiff, adapter),
    ...evaluateTestRules(scannableDiff, adapter),
    ...evaluateSecretRules(scannableDiff, adapter),
    ...evaluateApiContractRules(scannableDiff, adapter),
  ];

  const findings = sortFindings(rawFindings);

  const breakdown: CategoryBreakdown[] = CATEGORY_ORDER.map((categoryId) => {
    const config = CATEGORY_CONFIG[categoryId];
    const max = weights[categoryId];
    const catFindings = findings.filter((f) => f.category === categoryId);
    const rawScore = catFindings.reduce((sum, f) => sum + f.points, 0);
    const score = Math.min(max, rawScore);

    return {
      id: categoryId,
      label: config.label,
      score,
      rawScore,
      max,
      tone: categoryTone(score, max),
      findingCount: catFindings.length,
    };
  });

  const baseScore = Math.min(
    100,
    breakdown.reduce((sum, item) => sum + item.score, 0),
  );

  // Critical secret policy: leaked live credentials cannot stay Low Risk
  // solely because Secret Hygiene carries 20/100 weight in the additive model.
  const criticalSecrets = findings.filter(
    (f) => f.category === 'secrets' && f.severity === 'critical',
  );
  let escalation: ScoreEscalation | null = null;
  let score = baseScore;

  if (criticalSecrets.length > 0) {
    const floor = criticalSecrets.length >= 2 ? 92 : 85;
    if (baseScore < floor) {
      score = floor;
      escalation = {
        reason:
          criticalSecrets.length >= 2
            ? `Critical secret policy (${criticalSecrets.length} live secrets detected)`
            : 'Critical secret policy (live secret detected)',
        baseScore,
        escalatedScore: floor,
      };
    }
  }

  const end = performance.now();
  const latencyMs = Math.max(0.1, Number((end - start).toFixed(1)));
  const tone = overallTone(score);

  return {
    score,
    baseScore,
    tone,
    label: overallLabel(tone),
    escalation,
    breakdown,
    findings,
    filesChanged: parsed.files.length,
    ignoredFiles,
    additions: parsed.totalAdditions,
    deletions: parsed.totalDeletions,
    summary: parsed.summary,
    latencyMs,
    adapter,
  };
}
