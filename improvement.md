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
![DONE](https://img.shields.io/badge/status-DONE-16a34a) **Priority:** Medium

- **What was done:**
  - Added a zero-dependency script at `scripts/sync-engine.mjs` with root npm scripts `npm run sync:engine` and `npm run check:engine`.
  - Added `npm run check:engine` to `.github/workflows/ci.yml` so any drift between `src/` and `web/src/lib/` fails CI immediately.
  - Updated `CONTRIBUTING.md` to document the sync workflow.
- **Why:** Keeping `web/src/lib/` self-contained preserves standalone Vercel builds when Root Directory is set to `web/`, while automated byte-level CI verification eliminates silent drift between the Action and browser engines.
- **Tasks:**
  - [x] Implement automated sync and CI drift check (`scripts/sync-engine.mjs` + `check:engine`).
  - [x] Keep standalone `web/` builds (e.g., Vercel) working cleanly.

---

### 5. Cleanup & Consistency Polish
![DONE](https://img.shields.io/badge/status-DONE-16a34a) **Priority:** Low

- **What was done:**
  - **Ignored-file indicator in Playground UI:** Updated `web/src/components/ScorecardPreview.tsx` to display `result.ignoredFiles` when greater than `0`.
  - **Workflow checkout version parity:** Updated `actions/checkout@v4` → `actions/checkout@v7` in `src/reporter.ts` (synced to `web/src/lib/reporter.ts`) and `README.md`.
  - **Repository license:** Added an MIT `LICENSE` file at the repo root.
  - **Unused root dependencies:** Confirmed `express`, `dotenv`, and `@google/genai` have zero imports in `src/` or `web/src/`. Kept intact in root `package.json` for now to avoid disrupting the managed workspace lockfile/runtime (`dist/action.cjs` bundles zero external runtime dependencies).
- **Why:** Improves UI clarity, keeps generated workflows aligned with CI, enables public open-source reuse via MIT licensing, and avoids breaking the host workspace environment while keeping the Action bundle self-contained.
- **Tasks:**
  - [x] Display `result.ignoredFiles` in `ScorecardPreview.tsx` when `> 0`.
  - [x] Align `generateWorkflowYaml()` and `README.md` to `actions/checkout@v7`.
  - [x] Add MIT `LICENSE` file at repository root.
  - [x] Audit unused root dependencies (verified zero imports; kept safely deferred for host environment compatibility).

---

## Scope Guardrails

Keep all future tasks focused on:
- Deterministic PR diff risk scoring (0–100) and low false-positive rules.
- Reliable, least-privilege GitHub Action execution and idempotent PR reporting.
- Fast, accurate browser playground and setup wizard matching the Action engine.
- Zero committed coverage/test-result artifacts and 100% coverage on core scoring logic.
