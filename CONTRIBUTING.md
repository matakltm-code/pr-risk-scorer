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
   Keep deterministic scoring modules in `src/` and `web/src/lib/` synchronized by running `npm run sync:engine`. CI runs `npm run check:engine` and the parity test in `tests/scorerAndReporter.test.ts` to catch any drift while keeping `web/` standalone for Vercel deployments.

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

## Releasing the Action (`@v1`)

`main` stays free of bundled artifacts (`dist/` is gitignored). When cutting a release for external repositories:

1. Tag the tested commit with a semver tag (`vMAJOR.MINOR.PATCH`) and push it:
   ```bash
   git tag v1.0.0
   git push origin v1.0.0
   ```
2. `.github/workflows/release-action.yml` automatically runs lint, unit tests with the 100% core coverage gate, and `npm run build:action`.
3. It force-adds only `dist/action.cjs` onto the `release/v1` branch and moves the floating major tag `v1` to that commit so `uses: matakltm-code/pr-risk-scorer@v1` works without requiring consumers to build anything.
4. You can also re-run publishing manually via **Actions → Release Action → Run workflow** with an existing `vMAJOR.MINOR.PATCH` tag.

