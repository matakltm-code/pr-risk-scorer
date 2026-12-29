import type { Finding, ParsedDiff, RuleDefinition, StackAdapter } from '../types';

export const MIGRATION_RULES: RuleDefinition[] = [
  {
    rule: 'DB-MIG-001',
    category: 'migrations',
    title: 'Blocking index creation without CONCURRENTLY',
    points: 20,
    severity: 'high',
    summary: 'CREATE INDEX without CONCURRENTLY acquires a SHARE lock blocking concurrent writes.',
  },
  {
    rule: 'DB-MIG-002',
    category: 'migrations',
    title: 'Destructive column/table drop or truncate',
    points: 15,
    severity: 'high',
    summary: 'Flags DROP COLUMN, DROP TABLE, TRUNCATE, Schema::dropIfExists, and op.drop_column/table.',
  },
  {
    rule: 'DB-MIG-003',
    category: 'migrations',
    title: 'Table rewrite or non-null column without default',
    points: 12,
    severity: 'medium',
    summary: 'Detects ALTER TABLE column type changes or NOT NULL additions lacking a default value.',
  },
  {
    rule: 'DB-MIG-004',
    category: 'migrations',
    title: 'Unindexed foreign key constraint',
    points: 10,
    severity: 'medium',
    summary: 'Flags newly added foreign key REFERENCES without a matching index in the same migration.',
  },
];

function isMigrationFile(path: string, adapter: StackAdapter): boolean {
  const lower = path.toLowerCase();
  if (/(^|\/)(migrations?|migrate|db\/migrate|schema)(\/|$)/.test(lower)) return true;
  if (lower.endsWith('.sql')) return true;
  if (adapter === 'laravel' && lower.includes('database/migrations/')) return true;
  if (adapter === 'python' && (lower.includes('alembic/') || lower.includes('versions/'))) return true;
  return false;
}

const NON_CONCURRENT_INDEX_RE = /\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+(?!CONCURRENTLY\b)(?:IF\s+NOT\s+EXISTS\s+)?\w+/i;
const DESTRUCTIVE_SQL_RE = /\b(?:DROP\s+(?:COLUMN|TABLE)|TRUNCATE\s+TABLE)\b/i;
const LARAVEL_DESTRUCTIVE_RE = /(?:->dropColumn\s*\(|Schema::drop(?:IfExists)?\s*\()/;
const ALEMBIC_DESTRUCTIVE_RE = /\bop\.drop_(?:column|table)\s*\(/;
const ALTER_REWRITE_RE = /\bALTER\s+TABLE\s+\S+\s+(?:ALTER\s+COLUMN\s+\S+\s+(?:TYPE|SET\s+DATA\s+TYPE)|ADD\s+(?:COLUMN\s+)?\S+\s+[^;\n]*\bNOT\s+NULL\b(?!.*\bDEFAULT\b))/i;
const FOREIGN_KEY_RE = /\bREFERENCES\s+[a-zA-Z_]\w*\s*\(/i;
const CREATE_INDEX_RE = /\bCREATE\s+(?:UNIQUE\s+)?INDEX\b/i;

export function evaluateMigrationRules(parsed: ParsedDiff, adapter: StackAdapter): Finding[] {
  const findings: Finding[] = [];

  for (const file of parsed.files) {
    const looksLikeMigration = isMigrationFile(file.path, adapter);
    const hasSqlStatements = file.addedLines.some((l) =>
      /\b(CREATE\s+(?:UNIQUE\s+)?INDEX|ALTER\s+TABLE|DROP\s+(?:COLUMN|TABLE)|TRUNCATE\s+TABLE)\b/i.test(l.content)
      || LARAVEL_DESTRUCTIVE_RE.test(l.content)
      || ALEMBIC_DESTRUCTIVE_RE.test(l.content),
    );

    if (!looksLikeMigration && !hasSqlStatements) continue;

    let flaggedIndex = false;
    let flaggedDrop = false;
    let flaggedRewrite = false;
    let flaggedFk = false;

    const hasIndexAdded = file.addedLines.some((l) => CREATE_INDEX_RE.test(l.content));

    for (const added of file.addedLines) {
      const text = added.content.trim();
      if (!text || text.startsWith('--') || text.startsWith('//') || text.startsWith('#')) {
        continue;
      }

      if (!flaggedIndex && NON_CONCURRENT_INDEX_RE.test(text)) {
        flaggedIndex = true;
        findings.push({
          id: `db-mig-001-${file.path}-${added.lineNumber}`,
          rule: 'DB-MIG-001',
          category: 'migrations',
          severity: 'high',
          tone: 'high',
          points: 20,
          title: 'Blocking index creation without CONCURRENTLY',
          file: file.path,
          line: added.lineNumber,
          detail: `Detected non-concurrent index statement "${text.slice(0, 72)}". CREATE INDEX acquires a SHARE lock that blocks writes on active tables.`,
          recommendation: 'Use CREATE INDEX CONCURRENTLY outside an explicit transaction block to avoid write downtime.',
        });
      }

      if (
        !flaggedDrop &&
        (DESTRUCTIVE_SQL_RE.test(text) || LARAVEL_DESTRUCTIVE_RE.test(text) || ALEMBIC_DESTRUCTIVE_RE.test(text))
      ) {
        flaggedDrop = true;
        findings.push({
          id: `db-mig-002-${file.path}-${added.lineNumber}`,
          rule: 'DB-MIG-002',
          category: 'migrations',
          severity: 'high',
          tone: 'high',
          points: 15,
          title: 'Destructive column or table drop in migration',
          file: file.path,
          line: added.lineNumber,
          detail: `Detected destructive DDL statement "${text.slice(0, 72)}". Dropping columns or tables in the same deploy as application code breaks rolling releases.`,
          recommendation: 'Follow expand-and-contract: stop reading/writing the column first, deploy, then drop it in a follow-up migration.',
        });
      }

      if (!flaggedRewrite && ALTER_REWRITE_RE.test(text)) {
        flaggedRewrite = true;
        findings.push({
          id: `db-mig-003-${file.path}-${added.lineNumber}`,
          rule: 'DB-MIG-003',
          category: 'migrations',
          severity: 'medium',
          tone: 'medium',
          points: 12,
          title: 'Potential table rewrite or NOT NULL column without default',
          file: file.path,
          line: added.lineNumber,
          detail: `Statement "${text.slice(0, 72)}" may acquire an ACCESS EXCLUSIVE lock or fail against existing rows.`,
          recommendation: 'Add nullable columns first, backfill in batches, then apply NOT NULL constraints with NOT VALID + VALIDATE.',
        });
      }

      if (!flaggedFk && FOREIGN_KEY_RE.test(text) && !hasIndexAdded) {
        flaggedFk = true;
        findings.push({
          id: `db-mig-004-${file.path}-${added.lineNumber}`,
          rule: 'DB-MIG-004',
          category: 'migrations',
          severity: 'medium',
          tone: 'medium',
          points: 10,
          title: 'Foreign key added without accompanying index',
          file: file.path,
          line: added.lineNumber,
          detail: `Line references a parent table without an index definition in the same migration diff.`,
          recommendation: 'Add a concurrent index on the referencing column to prevent sequential scans on cascading deletes and joins.',
        });
      }
    }
  }

  return findings;
}
