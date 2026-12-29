# Contributing to PR Risk Scorer

Thank you for contributing to PR Risk Scorer. All pull requests are verified by `.github/workflows/ci.yml` before merge.

## Testing & Coverage Rules

1. **100% coverage on deterministic core logic (hard gate):**
   Every PR and feature addition must maintain **100% coverage** across **lines, branches, functions, and statements** for the deterministic core modules:
   - `src/diffParser.ts`
   - `src/scorer.ts`
   - `src/reporter.ts`
   - `src/rules/**`

   CI runs `npm run test:coverage` using the thresholds enforced in `vitest.config.ts` and fails if any metric drops below 100%.

2. **Action & web parity:**
   Keep deterministic scoring modules in `src/` and `web/src/lib/` synchronized. The automated parity test in `tests/scorerAndReporter.test.ts` fails if scores or category breakdowns diverge across any preset.

3. **Roadmap toward 100% repo-wide coverage:**
   `src/action.ts` (GitHub REST/env glue) and `web/src/components/**` (UI components) are currently excluded from the 100% core coverage gate. Future improvements should incrementally add integration and component tests to expand 100% coverage across the entire repository.

4. **Never commit generated test or build artifacts:**
   Do **not** commit `coverage/`, `*.lcov`, test output JSON/XML, `dist/`, `web/dist/`, or `node_modules/`. CI uploads coverage reports as temporary workflow artifacts (`core-coverage-report`, 14-day retention) instead of storing them in Git.

## Local Verification Checklist

Before opening a pull request, run:

```bash
npm run lint           # Type-check both src/ and web/src/
npm run test:coverage  # Verify all unit tests pass with 100% core coverage
npm run build:action   # Confirm dist/action.cjs bundles cleanly
cd web && npm run lint && npm run build
```
