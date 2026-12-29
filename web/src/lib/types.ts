export type RiskCategory = 'migrations' | 'tests' | 'secrets' | 'apiContracts';

export type RiskTone = 'low' | 'medium' | 'high';

export type Severity = 'low' | 'medium' | 'high' | 'critical';

export type StackAdapter = 'generic' | 'typescript' | 'laravel' | 'python';

export type PresetKey = 'migration' | 'tests' | 'secret' | 'clean';

export type DiffLineKind = 'meta' | 'hunk' | 'add' | 'del' | 'context';

export interface DiffLine {
  kind: DiffLineKind;
  content: string;
  oldLineNumber: number | null;
  newLineNumber: number | null;
}

export interface DiffFile {
  oldPath: string;
  newPath: string;
  path: string;
  additions: number;
  deletions: number;
  isNewFile: boolean;
  isDeletedFile: boolean;
  isRenamed: boolean;
  isBinary: boolean;
  lines: DiffLine[];
  addedLines: Array<{ content: string; lineNumber: number }>;
  removedLines: Array<{ content: string; lineNumber: number }>;
}

export interface ParsedDiff {
  files: DiffFile[];
  totalAdditions: number;
  totalDeletions: number;
  summary: string;
}

export interface Finding {
  id: string;
  rule: string;
  category: RiskCategory;
  severity: Severity;
  tone: RiskTone;
  points: number;
  title: string;
  file: string;
  line: number | null;
  detail: string;
  recommendation: string;
}

export interface CategoryWeightConfig {
  id: RiskCategory;
  label: string;
  max: number;
  description: string;
}

export type CategoryWeights = Partial<Record<RiskCategory, number>>;

export interface ScoreOptions {
  weights?: CategoryWeights;
  ignore?: string[];
}

export interface RepoConfig {
  failAbove?: number;
  weights?: CategoryWeights;
  ignore?: string[];
}

export interface CategoryBreakdown {
  id: RiskCategory;
  label: string;
  score: number;
  rawScore: number;
  max: number;
  tone: RiskTone;
  findingCount: number;
}

export interface ScoreEscalation {
  reason: string;
  baseScore: number;
  escalatedScore: number;
}

export interface ScanResult {
  score: number;
  baseScore: number;
  tone: RiskTone;
  label: 'Low Risk' | 'Medium Risk' | 'High Risk';
  escalation: ScoreEscalation | null;
  breakdown: CategoryBreakdown[];
  findings: Finding[];
  filesChanged: number;
  ignoredFiles: number;
  additions: number;
  deletions: number;
  summary: string;
  latencyMs: number;
  adapter: StackAdapter;
}

export interface PresetSample {
  key: PresetKey;
  label: string;
  prNumber: number;
  description: string;
  diff: string;
}

export interface WizardConfig {
  adapter: StackAdapter;
  threshold: number;
  aiSummary: boolean;
}

export interface RuleDefinition {
  rule: string;
  category: RiskCategory;
  title: string;
  points: number;
  severity: Severity;
  summary: string;
}
