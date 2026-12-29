import { describe, expect, it } from 'vitest';
import { parseUnifiedDiff } from '../src/diffParser';
import { evaluateMigrationRules } from '../src/rules/migrations';

describe('evaluateMigrationRules', () => {
  it('ignores non-migration files without SQL statements', () => {
    const parsed = parseUnifiedDiff([
      'diff --git a/src/utils/math.ts b/src/utils/math.ts',
      '@@ -1,1 +1,2 @@',
      ' export const add = (a: number, b: number) => a + b;',
      '+export const sub = (a: number, b: number) => a - b;',
    ].join('\n'));
    expect(evaluateMigrationRules(parsed, 'generic')).toEqual([]);
  });

  it('flags non-concurrent index, destructive drop, rewrite, and unindexed foreign key', () => {
    const parsed = parseUnifiedDiff([
      'diff --git a/migrations/001_orders.sql b/migrations/001_orders.sql',
      '@@ -1,1 +1,8 @@',
      '+-- comment line ignored',
      '+CREATE INDEX idx_orders_status ON orders (status);',
      '+CREATE INDEX idx_orders_dup ON orders (created_at);',
      '+ALTER TABLE orders DROP COLUMN legacy_id;',
      '+ALTER TABLE orders ALTER COLUMN amount TYPE bigint;',
      '+ALTER TABLE orders ADD COLUMN org_id bigint REFERENCES orgs(id);',
      '+',
    ].join('\n'));

    const findings = evaluateMigrationRules(parsed, 'generic');
    // index was added in same migration, so DB-MIG-004 should not fire here
    expect(findings.map((f) => f.rule)).toEqual(['DB-MIG-001', 'DB-MIG-002', 'DB-MIG-003']);
  });

  it('flags unindexed foreign key when no index is added in the migration', () => {
    const parsed = parseUnifiedDiff([
      'diff --git a/migrations/002_fk.sql b/migrations/002_fk.sql',
      '@@ -1,0 +1,1 @@',
      '+ALTER TABLE invoices ADD COLUMN customer_id uuid REFERENCES customers(id);',
    ].join('\n'));

    const findings = evaluateMigrationRules(parsed, 'generic');
    expect(findings.map((f) => f.rule)).toEqual(['DB-MIG-004']);
    expect(findings[0].points).toBe(10);
  });

  it('supports standalone .sql files and python alembic migration adapters', () => {
    const sqlDiff = parseUnifiedDiff([
      'diff --git a/sql/patch_orders.sql b/sql/patch_orders.sql',
      '@@ -1,0 +1,1 @@',
      '+CREATE INDEX idx_patch ON orders (id);',
    ].join('\n'));
    expect(evaluateMigrationRules(sqlDiff, 'generic').map((f) => f.rule)).toEqual(['DB-MIG-001']);

    const laravelDiff = parseUnifiedDiff([
      'diff --git a/database/migrations/2026_01_01_drop_col.php b/database/migrations/2026_01_01_drop_col.php',
      '@@ -1,0 +1,1 @@',
      '+$table->dropColumn("legacy");',
    ].join('\n'));
    expect(evaluateMigrationRules(laravelDiff, 'laravel').map((f) => f.rule)).toEqual(['DB-MIG-002']);

    const pythonDiff = parseUnifiedDiff([
      'diff --git a/versions/001_init.py b/versions/001_init.py',
      '@@ -1,0 +1,2 @@',
      '+# comment',
      '+op.drop_table("old_events")',
    ].join('\n'));
    expect(evaluateMigrationRules(pythonDiff, 'python').map((f) => f.rule)).toEqual(['DB-MIG-002']);
  });

  it('allows CREATE INDEX CONCURRENTLY without raising DB-MIG-001', () => {
    const parsed = parseUnifiedDiff([
      'diff --git a/migrations/003_safe.sql b/migrations/003_safe.sql',
      '@@ -1,0 +1,1 @@',
      '+CREATE INDEX CONCURRENTLY idx_orders_user ON orders (user_id);',
    ].join('\n'));
    expect(evaluateMigrationRules(parsed, 'generic')).toEqual([]);
  });
});
