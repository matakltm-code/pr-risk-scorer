# Project Improvements Roadmap

Tracking in-scope improvements for **PR Risk Scorer** (deterministic GitHub Action + interactive web playground).  
No code changes are started from this document until explicitly scheduled.

## Status Legend

- ![DONE](https://img.shields.io/badge/status-DONE-16a34a) Completed and verified in the repo
- ![PENDING](https://img.shields.io/badge/status-PENDING-d97706) Approved next step / ready to implement
- ![IDEA](https://img.shields.io/badge/status-IDEA-2563eb) Useful enhancement to evaluate later (strictly in scope)

---

## Completed Baseline

- ![DONE](https://img.shields.io/badge/status-DONE-16a34a) **Monorepo structure (`src/` + `web/`)**  
  Separated the GitHub Action entrypoint and deterministic engine at the repo root from the standalone Vite + React + Tailwind playground in `web/`.

- ![DONE](https://img.shields.io/badge/status-DONE-16a34a) **100% deterministic core coverage gate**  
  Enforced 100% coverage (`lines`, `branches`, `functions`, `statements`) on `src/diffParser.ts`, `src/scorer.ts`, `src/reporter.ts`, and `src/rules/**` in CI without committing test artifacts.

- ![DONE](https://img.shields.io/badge/status-DONE-16a34a) **Action hardening & idempotent reporting**  
  Added `<!-- pr-risk-scorer -->` comment marker with paginated updates, concise `$GITHUB_STEP_SUMMARY` output, `findings-count` output, rename/binary diff handling, default/custom ignore globs, secret redaction before optional AI summary, and an 8-second AI timeout fallback.

- ![DONE](https://img.shields.io/badge/status-DONE-16a34a) **Dogfooding workflow & CommonJS bundle fix**  
  Added `.github/workflows/pr-risk-dogfood.yml` using `uses: ./`, switched bundle output from `dist/action.js` to `dist/action.cjs` to avoid `"type": "module"` crashes, added the optional `github-token` input, and added clear diff/API error logging.

---

## Planned Improvements

### 1. Publish `@v1` Bundle for External Repositories
![DONE](https://img.shields.io/badge/status-DONE-16a34a) ![PENDING](https://img.shields.io/badge/manual%20check-PENDING-d97706) **Priority:** High

- **What was done:**
  - Added `.github/workflows/release-action.yml` (triggered on semver tags `v*.*.*` or manual `workflow_dispatch`) to run `npm ci`, `npm run lint`, `npm run test:coverage` (100% gate), and `npm run build:action`.
  - Configured the workflow to force-add only `dist/action.cjs` onto the `release/v<major>` branch and move the floating major tag `v<major>` (e.g., `v1`) to that commit.
  - Documented the tag-and-publish flow in `CONTRIBUTING.md`.
- **Why:** GitHub Actions does not run `npm run build:action` on consumer repositories. Publishing the verified `dist/action.cjs` bundle onto `release/v1` and tag `v1` lets `uses: matakltm-code/pr-risk-scorer@v1` work out of the box while keeping `main` clean of build artifacts.
- **Tasks:**
  - [x] Choose and implement release publishing strategy (push `dist/action.cjs` on release branch + floating major tag via workflow).
  - [x] Document the exact release flow in `CONTRIBUTING.md`.
  - [ ] Manually confirm the live `test/dogfood-action` PR creates a scorecard comment and updates it in place on a second push, then push the first `v1.0.0` tag to trigger `Release Action`.

---

### 2. Fix `.pr-risk.json` `failAbove` Override Precedence
![DONE](https://img.shields.io/badge/status-DONE-16a34a) **Priority:** High

- **What was done:**
  - Removed the hardcoded `default: "70"` from `fail-above` in `action.yml` and updated its description to clarify precedence.
  - Added clear threshold source logging in `src/action.ts` (`fail-above input` vs config file path vs `default`).
  - Added an **Optional `.pr-risk.json` Config** example section to `README.md` and updated the `Action Inputs` table.
- **Why:** Previously, `default: "70"` caused GitHub Actions to always populate `INPUT_FAIL_ABOVE=70`, which silently ignored `failAbove` inside `.pr-risk.json`. Removing the manifest default restores the intended precedence (`fail-above` input → `.pr-risk.json` `failAbove` → fallback `70`) and makes debugging transparent in workflow logs.
- **Tasks:**
  - [x] Remove the hardcoded `default` for `fail-above` in `action.yml` and keep `70` as the fallback inside `src/action.ts`.
  - [x] Add a short `.pr-risk.json` configuration example to `README.md`.
  - [x] Log the resolved threshold source in Action output logs.

---

### 3. Add Unit Tests for `src/action.ts`
![DONE](https://img.shields.io/badge/status-DONE-16a34a) **Priority:** Medium

- **What was done:**
  - Extracted Action runtime helpers and `runAction()` into `src/actionCore.ts` (zero side effects on import) and kept `src/action.ts` as a thin CLI entrypoint calling `runAction()`.
  - Added `tests/action.test.ts` covering input/adapter/threshold parsing, `.pr-risk.json` loading & invalid JSON handling, `GITHUB_EVENT_PATH` parsing, `baseSha...headSha` diff & `HEAD~1..HEAD` fallback, secret redaction & timeout handling for optional AI summaries, paginated PR comment lookup, `PATCH`/`POST` comment upserting, HTTP error diagnostics, `GITHUB_OUTPUT` heredoc formatting, and end-to-end `runAction()` precedence.
- **Why:** Splitting the CLI wrapper from `actionCore.ts` lets Vitest exercise the full Action runtime without esbuild CJS warnings or `VITEST` environment hacks, catching regressions before manual PR dogfooding while preserving the 100% coverage gate on deterministic core modules.
- **Tasks:**
  - [x] Refactor small helpers for clean testability without changing runtime behavior.
  - [x] Add mocked Vitest tests covering happy paths and failure cases in `src/action.ts`.

---

### 4. Eliminate Manual Sync Between `src/` and `web/src/lib/`
![IDEA](https://img.shields.io/badge/status-IDEA-2563eb) **Priority:** Medium

- The scoring engine currently lives in both `src/` and `web/src/lib/` and is kept aligned manually (guarded by the parity test).
- **Tasks:**
  - [ ] Evaluate importing the shared engine into `web/` via alias or adding an automated sync check script.
  - [ ] Keep standalone `web/` builds (e.g., Vercel) working cleanly.

---

### 5. Cleanup & Consistency Polish
![IDEA](https://img.shields.io/badge/status-IDEA-2563eb) **Priority:** Low

- **Unused root dependencies:** Evaluate removing unused packages (`express`, `dotenv`, `@google/genai`, `@types/express`) from root `package.json` to keep `npm ci` lean.
- **Ignored-file indicator in Playground UI:** Display `result.ignoredFiles` in `web/src/components/ScorecardPreview.tsx` when greater than `0`.
- **Workflow checkout version parity:** Align `generateWorkflowYaml()` in `src/reporter.ts` and `README.md` (`actions/checkout@v4` vs `@v7`).
- **Repository license:** Add a `LICENSE` file before public adoption of the Action.

---

## Scope Guardrails

Keep all future tasks focused on:
- Deterministic PR diff risk scoring (0–100) and low false-positive rules.
- Reliable, least-privilege GitHub Action execution and idempotent PR reporting.
- Fast, accurate browser playground and setup wizard matching the Action engine.
- Zero committed coverage/test-result artifacts and 100% coverage on core scoring logic.
