import { describe, expect, it } from 'vitest';
import { parseUnifiedDiff } from '../src/diffParser';
import { evaluateApiContractRules } from '../src/rules/apiContracts';

describe('evaluateApiContractRules', () => {
  it('skips tests, config, and migration directories', () => {
    const parsed = parseUnifiedDiff([
      'diff --git a/tests/api.test.ts b/tests/api.test.ts',
      '@@ -1,1 +1,1 @@',
      '-router.get("/v1/items", h);',
      'diff --git a/config/api.ts b/config/api.ts',
      '@@ -1,1 +1,1 @@',
      '-oldKey: "a",',
    ].join('\n'));
    expect(evaluateApiContractRules(parsed, 'generic')).toEqual([]);
  });

  it('detects removed HTTP routes across generic, laravel, and python adapters', () => {
    const generic = parseUnifiedDiff([
      'diff --git a/src/routes/orders.ts b/src/routes/orders.ts',
      '@@ -1,1 +1,0 @@',
      '-router.get("/v1/orders", listOrders);',
    ].join('\n'));
    expect(evaluateApiContractRules(generic, 'generic')[0].rule).toBe('API-CTR-001');

    const laravel = parseUnifiedDiff([
      'diff --git a/routes/api.php b/routes/api.php',
      '@@ -1,1 +1,0 @@',
      '-Route::get("/legacy", [Ctrl::class, "index"]);',
    ].join('\n'));
    expect(evaluateApiContractRules(laravel, 'laravel')[0].rule).toBe('API-CTR-001');

    const python = parseUnifiedDiff([
      'diff --git a/users_router.py b/users_router.py',
      '@@ -1,1 +1,0 @@',
      '-app.get("/old-users")',
    ].join('\n'));
    expect(evaluateApiContractRules(python, 'python')[0].rule).toBe('API-CTR-001');
  });

  it('detects removed response fields while ignoring re-added keys and status/headers keys', () => {
    const parsed = parseUnifiedDiff([
      'diff --git a/src/api/v2/items.ts b/src/api/v2/items.ts',
      '@@ -1,4 +1,2 @@',
      '-  status: 200,',
      '-  keptKey: item.kept,',
      '-  legacyRef: item.legacy,',
      '+  keptKey: item.kept,',
    ].join('\n'));
    const findings = evaluateApiContractRules(parsed, 'generic');
    expect(findings.map((f) => f.rule)).toEqual(['API-CTR-002']);
    expect(findings[0].title).toContain('legacyRef');
  });

  it('detects HTTP status code changes in API handlers', () => {
    const parsed = parseUnifiedDiff([
      'diff --git a/openapi.yaml b/openapi.yaml',
      '@@ -1,1 +1,1 @@',
      '-  res.status(200);',
      '+  res.status(201);',
    ].join('\n'));
    const findings = evaluateApiContractRules(parsed, 'generic');
    expect(findings.map((f) => f.rule)).toEqual(['API-CTR-004']);
  });

  it('flags unverified exported service return shifts only when tests are absent', () => {
    const untested = parseUnifiedDiff([
      'diff --git a/src/services/pricing.ts b/src/services/pricing.ts',
      '@@ -1,2 +1,2 @@',
      ' export function price(n: number) {',
      '-  return n;',
      '+  return n * 0.9;',
    ].join('\n'));
    expect(evaluateApiContractRules(untested, 'typescript').map((f) => f.rule)).toEqual(['API-CTR-003']);

    const tested = parseUnifiedDiff([
      'diff --git a/src/services/pricing.ts b/src/services/pricing.ts',
      '@@ -1,2 +1,2 @@',
      ' export function price(n: number) {',
      '-  return n;',
      '+  return n * 0.9;',
      'diff --git a/tests/pricing.test.ts b/tests/pricing.test.ts',
      '@@ -1,0 +1,1 @@',
      '+it("prices", () => {});',
    ].join('\n'));
    expect(evaluateApiContractRules(tested, 'typescript')).toEqual([]);

    const pythonTested = parseUnifiedDiff([
      'diff --git a/src/services/pricing.py b/src/services/pricing.py',
      '@@ -1,2 +1,2 @@',
      ' def price(n):',
      '-  return n',
      '+  return n * 2',
      'diff --git a/app/test_pricing.py b/app/test_pricing.py',
      '@@ -1,0 +1,1 @@',
      '+def test_price(): pass',
    ].join('\n'));
    expect(evaluateApiContractRules(pythonTested, 'python')).toEqual([]);
  });

  it('ignores non-object lines, unchanged routes, and non-exported service helpers', () => {
    const parsed = parseUnifiedDiff([
      'diff --git a/src/api/keep.ts b/src/api/keep.ts',
      '@@ -1,2 +1,2 @@',
      '-// plain comment',
      '-router.get("/keep", oldHandler);',
      '+router.get("/keep", newHandler);',
      'diff --git a/src/services/internal.ts b/src/services/internal.ts',
      '@@ -1,2 +1,2 @@',
      ' const helper = (n: number) => {',
      '-  return n;',
      '+  return n + 1;',
    ].join('\n'));
    expect(evaluateApiContractRules(parsed, 'generic')).toEqual([]);
  });
});
