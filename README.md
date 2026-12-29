# PR Risk Scorer

[![CI](https://github.com/matakltm-code/pr-risk-scorer/actions/workflows/ci.yml/badge.svg)](https://github.com/matakltm-code/pr-risk-scorer/actions/workflows/ci.yml)

Deterministic pull request risk scoring before merge. Evaluates unified git diffs on a 0–100 scale for unsafe database migrations, missing test coverage, leaked secrets, and API contract breaks—with zero required LLM calls and an optional AI summary when enabled.

**Live Playground:** Try diffs directly in your browser at [pr-risk-scorer-web.vercel.app](https://pr-risk-scorer-web.vercel.app/).

## Monorepo Layout

```text
.
├── action.yml              # GitHub Action manifest (Node 20)
├── src/                    # Action entrypoint & deterministic scoring engine
│   ├── action.ts           # Reads PR diff, computes score, posts comment, gates merge
│   ├── diffParser.ts       # Unified diff parser with exact line tracking
│   ├── scorer.ts           # Weighted 0–100 calculator & critical secret policy
│   ├── reporter.ts         # GitHub PR Markdown & workflow YAML formatter
│   ├── types.ts            # Shared TypeScript interfaces
│   └── rules/
│       ├── index.ts
│       ├── migrations.ts
│       ├── tests.ts
│       ├── secrets.ts
│       └── apiContracts.ts
├── web/                    # Standalone Vite + React + TypeScript + Tailwind playground
│   ├── index.html
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   └── src/
│       ├── App.tsx
│       ├── components/     # Header, DiffPlayground, ScorecardPreview, SetupWizard, RulesModal
│       └── lib/            # Browser-bundled deterministic engine & preset diffs
├── package.json            # Root scripts (dev, build, build:action, lint)
├── tsconfig.json           # Root TypeScript check covering src/ and web/src/
└── vite.config.ts          # Convenience root Vite config targeting web/
```

## Local Development

Run the interactive web playground directly inside `web/`:

```bash
cd web
npm install
npm run dev
```

Or run from the repo root:

```bash
npm install
npm run dev
```

Build commands:

```bash
npm run lint           # Type-check both src/ and web/src/
npm run test:coverage  # Run unit tests with 100% core coverage gate
npm run build          # Build the web playground into dist/
npm run build:action   # Bundle src/action.ts into dist/action.cjs for the GitHub Action
```

### Testing & CI

CI runs on every pull request, push to `main`, and manual dispatch via `.github/workflows/ci.yml`. Deterministic core modules (`src/diffParser.ts`, `src/scorer.ts`, `src/reporter.ts`, and `src/rules/**`) are gated at **100% coverage** across lines, branches, functions, and statements—coverage reports are uploaded as temporary workflow artifacts and never committed to Git. See [CONTRIBUTING.md](./CONTRIBUTING.md) for contributor rules.

### Dogfooding & Testing

Pull requests targeting `main` also run `.github/workflows/pr-risk-dogfood.yml`, which bundles `dist/action.cjs` and executes the local Action (`uses: ./`) with `fail-above: 100` so docs and UI PRs are scored without being blocked. To verify the full PR loop:

1. Push a test branch to this repository and open a pull request targeting `main` on GitHub.
2. Confirm the **PR Risk Dogfood** check posts a single scorecard comment (marked with `<!-- pr-risk-scorer -->`), logs `score`, `risk-level`, `blocked`, and `findings-count` outputs, and writes a summary table to the job's Step Summary.
3. Push a second commit to the same branch and confirm the existing PR comment is updated in place with no duplicate comment created.

## GitHub Actions Setup

Add `.github/workflows/pr-risk.yml` to your repository:

```yaml
name: PR Risk Scorer
on:
  pull_request:
    types: [opened, synchronize, reopened]
permissions:
  contents: read
  pull-requests: write
jobs:
  risk-score:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: matakltm-code/pr-risk-scorer@v1
        with:
          adapter: generic
          fail-above: 70
          comment-on-pr: true
          ai-summary: false
```

### Action Inputs

| Input | Default | Description |
| :--- | :--- | :--- |
| `adapter` | `generic` | Stack heuristics (`generic`, `typescript`, `laravel`, `python`) |
| `fail-above` | `70` (fallback) | Exits non-zero when score ≥ threshold. Overrides `.pr-risk.json` `failAbove` when explicitly set |
| `comment-on-pr` | `true` | Posts or updates a Markdown scorecard comment on the PR |
| `ai-summary` | `false` | Appends an optional Gemini summary after scoring when `GEMINI_API_KEY` is provided |
| `config-path` | `.pr-risk.json` | Optional JSON config file overriding `failAbove`, `weights`, and `ignore` globs |
| `github-token` | `""` | GitHub token for PR comments (falls back to `GITHUB_TOKEN` env var) |

### Optional `.pr-risk.json` Config

Add a `.pr-risk.json` file at your repo root to customize defaults without repeating workflow inputs. Precedence for the merge gate is: explicit `fail-above` input → `.pr-risk.json` `failAbove` → fallback `70`.

```json
{
  "failAbove": 60,
  "weights": {
    "migrations": 40,
    "tests": 25,
    "secrets": 20,
    "apiContracts": 15
  },
  "ignore": ["generated/**", "**/*.snapshot.ts"]
}
```

## Scoring Ruleset

Every category breakdown bar equals the exact sum of triggered findings in that category, capped at the category's maximum weight:

| Category | Max Weight | Rules |
| :--- | ---: | :--- |
| **DB Migrations** | 35 pts | `DB-MIG-001` (non-concurrent index), `DB-MIG-002` (destructive drop/truncate), `DB-MIG-003` (table rewrite / NOT NULL without default), `DB-MIG-004` (unindexed foreign key) |
| **Test Coverage** | 25 pts | `TEST-COV-001` (production change without test diff), `TEST-COV-002` (new branching/throw without unit tests), `TEST-COV-003` (skipped test directives) |
| **Secret Hygiene** | 20 pts | `SEC-LEAK-001`–`006` (Stripe live keys, AWS access keys, webhook secrets, private PEMs, cloud/SaaS tokens, JWTs & high-entropy literals; values redacted in output) |
| **API Contracts** | 20 pts | `API-CTR-001` (removed route), `API-CTR-002` (removed response field), `API-CTR-003` (unverified exported service return change), `API-CTR-004` (HTTP status mutation) |

**Risk bands:** `0–39` Low Risk · `40–69` Medium Risk · `70–100` High Risk.  
**Critical secret policy:** Live credential leaks escalate the overall risk score to a minimum floor of `85` (1 critical secret) or `92` (2+ critical secrets) so exposed keys cannot pass under the additive 20-point category cap. The base weighted score and escalation reason are always displayed transparently in the scorecard.

## Environment Variables

See `.env.example`. Deterministic scoring requires no API keys. `GEMINI_API_KEY` is only read by the GitHub Action when `ai-summary: true`.

## Author & Contact

- **Author:** Micheal Ataklt
- **Email:** [matakltm.code@gmail.com](mailto:matakltm.code@gmail.com)
- **Phone:** `0913833334`
- **Repository:** [https://github.com/matakltm-code/pr-risk-scorer](https://github.com/matakltm-code/pr-risk-scorer)
