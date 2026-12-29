import { describe, expect, it } from 'vitest';
import { parseUnifiedDiff } from '../src/diffParser';
import { evaluateTestRules } from '../src/rules/tests';

describe('evaluateTestRules', () => {
  it('returns no findings for docs/config-only diffs', () => {
    const parsed = parseUnifiedDiff([
      'diff --git a/README.md b/README.md',
      '@@ -1,1 +1,2 @@',
      ' # Title',
      '+Details',
      'diff --git a/config/app.ts b/config/app.ts',
      '@@ -1,1 +1,1 @@',
      '+export const timeout = 5000;',
    ].join('\n'));
    expect(evaluateTestRules(parsed, 'generic')).toEqual([]);
  });

  it('flags missing tests on critical API handlers (+23) and non-critical services (+15) with branching (+10)', () => {
    const apiDiff = parseUnifiedDiff([
      'diff --git a/src/api/users.ts b/src/api/users.ts',
      '@@ -1,0 +1,2 @@',
      '+export function getUser() { return {}; }',
      '+if (!ok) { throw new Error("fail"); }',
    ].join('\n'));
    const apiFindings = evaluateTestRules(apiDiff, 'typescript');
    expect(apiFindings.map((f) => [f.rule, f.points])).toEqual([
      ['TEST-COV-001', 23],
      ['TEST-COV-002', 10],
    ]);

    const svcDiff = parseUnifiedDiff([
      'diff --git a/src/services/mailer.ts b/src/services/mailer.ts',
      '@@ -1,1 +1,0 @@',
      '-export const old = 1;',
    ].join('\n'));
    const svcFindings = evaluateTestRules(svcDiff, 'typescript');
    expect(svcFindings).toHaveLength(1);
    expect(svcFindings[0].points).toBe(15);
    expect(svcFindings[0].line).toBe(1);

    const contextOnlySvc = parseUnifiedDiff([
      'diff --git a/src/services/noop.ts b/src/services/noop.ts',
      '@@ -1,1 +1,1 @@',
      ' export const unchanged = 1;',
    ].join('\n'));
    expect(evaluateTestRules(contextOnlySvc, 'generic')[0].line).toBeNull();
  });

  it('allows production changes when paired with test files across adapters', () => {
    const tsDiff = parseUnifiedDiff([
      'diff --git a/src/utils/calc.ts b/src/utils/calc.ts',
      '@@ -1,1 +1,1 @@',
      '+export const a = 1;',
      'diff --git a/src/utils/calc.test.ts b/src/utils/calc.test.ts',
      '@@ -1,1 +1,1 @@',
      '+it("works", () => expect(1).toBe(1));',
    ].join('\n'));
    expect(evaluateTestRules(tsDiff, 'typescript')).toEqual([]);

    const goDiff = parseUnifiedDiff([
      'diff --git a/app/calc.go b/app/calc.go',
      '@@ -1,1 +1,1 @@',
      '+func A() {}',
      'diff --git a/app/calc_test.go b/app/calc_test.go',
      '@@ -1,1 +1,1 @@',
      '+func TestA() {}',
    ].join('\n'));
    expect(evaluateTestRules(goDiff, 'generic')).toEqual([]);

    const pyDiff = parseUnifiedDiff([
      'diff --git a/app/billing.py b/app/billing.py',
      '@@ -1,1 +1,1 @@',
      '+def charge(): pass',
      'diff --git a/app/test_billing.py b/app/test_billing.py',
      '@@ -1,1 +1,1 @@',
      '+def test_charge(): pass',
    ].join('\n'));
    expect(evaluateTestRules(pyDiff, 'python')).toEqual([]);

    const laravelDiff = parseUnifiedDiff([
      'diff --git a/app/Http/UserController.php b/app/Http/UserController.php',
      '@@ -1,1 +1,1 @@',
      '+class UserController {}',
      'diff --git a/feature/UserFlow.php b/feature/UserFlow.php',
      '@@ -1,1 +1,1 @@',
      '+class UserFlow {}',
    ].join('\n'));
    expect(evaluateTestRules(laravelDiff, 'laravel')).toEqual([]);
  });

  it('flags newly skipped tests and deduplicates per test file', () => {
    const parsed = parseUnifiedDiff([
      'diff --git a/tests/auth.spec.ts b/tests/auth.spec.ts',
      '@@ -1,0 +1,2 @@',
      '+it.skip("first", () => {});',
      '+xit("second", () => {});',
    ].join('\n'));
    const findings = evaluateTestRules(parsed, 'typescript');
    expect(findings).toHaveLength(1);
    expect(findings[0].rule).toBe('TEST-COV-003');
    expect(findings[0].points).toBe(8);
  });
});
