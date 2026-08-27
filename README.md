# AI Risk Manager

An AI-native risk operations platform for payment businesses. It detects financial and
fraud risk, explains it with traceable evidence, supports investigation, recommends an
action, and records the human decision:

```
DETECT → EXPLAIN → INVESTIGATE → RECOMMEND → HUMAN DECISION
```

## What is deterministic and what is AI

This split is the product's central guarantee and is enforced architecturally.

| Deterministic (rules engine + statistics)                             | AI (LLM)                              |
| --------------------------------------------------------------------- | ------------------------------------- |
| Every risk score, band, threshold, count, percentage and rupee figure | Narrative explanation and synthesis   |
| Signal detection and anomaly classification                           | Pattern naming and causal reasoning   |
| Entity linking and alert ranking                                      | Drafted recommendations and rationale |

The AI tier is read-only. It never computes a number, never writes to a domain table,
and never executes an action. Every AI claim is validated against the underlying records
before it renders; unverifiable claims are dropped, not softened.

With `AI_ENABLED=false` the entire product still works — AI panels show a labelled
disabled state and nothing is fabricated.

## Status

**Complete.** The whole loop runs end to end:

- **Detect** — 14 deterministic rules and 5 anomaly detectors over 25,000 synthetic
  payments, producing scores, signals, a ranked alert queue and an entity graph.
- **Explain** — every score decomposes into observed value, threshold, baseline and the
  records that evidence it. An AI layer narrates it, and every claim it makes is validated
  against those records before it renders.
- **Investigate** — a workspace with timeline, related payments, entity graph and evidence,
  plus a copilot that answers questions by running read-only tools against the database and
  showing its work.
- **Recommend** — a drafted action with rationale, cited evidence, a reversibility flag and
  a "human must verify" checklist.
- **Decide** — a case with an immutable, hashed evidence bundle; a human records the
  decision under their own name; the audit trail is append-only.

Plus rules governance (`/rules`) with a dry-run that shows what a threshold change _would_
have done before it is saved, trends, and an anomaly feed.

See `Phases.md` for the plan and `Memory.md` for the decisions behind the code.

## Demo accounts

Seeded by `pnpm db:seed`, one per role. The password comes from `SEED_DEMO_PASSWORD`
(default `demo-analyst-2026`).

| Email             | Role    | Can                                            |
| ----------------- | ------- | ---------------------------------------------- |
| `priya@demo.test` | Manager | Everything, including rules and administration |
| `arjun@demo.test` | Analyst | Investigate, note, decide                      |
| `neha@demo.test`  | Viewer  | Read only                                      |

Publishing a password in a README is a demo-only pattern: this build contains no real
data and is not meant to be deployed anywhere reachable without changing it.

## Setup

Requires **Node 22.6 or newer** (the maintenance scripts use `--env-file` and Node's native
TypeScript support), **pnpm**, and **Docker** for Postgres.

**macOS / Linux**

```bash
pnpm install && pnpm approve-builds        # first run only, for native binaries
docker compose up -d db
cp .env.example .env                       # replace AUTH_SECRET
pnpm db:migrate                            # apply migrations
pnpm db:seed                               # generate and load the dataset (~5s)
pnpm risk:recompute                        # score it, build the graph and the queue (~5s)
pnpm dev
```

> **Handing this to someone else?** `docs/AGENT_SETUP.md` is a single prompt you can paste
> into a coding agent along with the folder path; it installs, seeds, verifies and reports
> back without further input.
>
> If the copy you received already contains a `.env`, it is configured and you can skip the
> `cp`/`Copy-Item` step below — overwriting it would wipe the API key it carries.

**Windows (PowerShell)**

Identical except for copying the env file:

```powershell
pnpm install; pnpm approve-builds
docker compose up -d db
Copy-Item .env.example .env                # replace AUTH_SECRET
pnpm db:migrate
pnpm db:seed
pnpm risk:recompute
pnpm dev
```

To generate `AUTH_SECRET` without OpenSSL:

```powershell
[Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Max 256 }))
```

Everything else is the same. There is nothing to compile: `argon2` ships a prebuilt
`win32-x64` binary, so no Visual Studio build tools are needed. Docker Desktop needs its
WSL 2 backend, which is the default. Use `Ctrl+C` to stop the dev server, and
`docker compose down` to stop the database.

To run the end-to-end suite you also need the browser binaries once:

```bash
pnpm exec playwright install chromium
```

### If something goes wrong

| Symptom                                        | Fix                                                                                                                                                                    |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Invalid environment configuration` on startup | `.env` is missing or incomplete. Copy `.env.example` again; the error names the exact variable.                                                                        |
| `Cannot find module '.prisma/client'`          | `pnpm db:generate`. This normally runs on install; pnpm can block it until `pnpm approve-builds`.                                                                      |
| `P1001: Can't reach database server`           | Postgres isn't up. `docker compose up -d db`, then wait a few seconds for its health check.                                                                            |
| Sign-in fails for every account                | Check `/api/health` first: 503 means Postgres is down — start Docker, then `docker compose up -d db`. If health is 200, the database was never seeded: `pnpm db:seed`. |
| The 3D entity network is blank                 | It needs WebGL. Without it the component renders nothing and the rest of the page is unaffected, by design.                                                            |
| Pages load but everything reads zero           | The dataset was never scored. `pnpm risk:recompute`.                                                                                                                   |
| Native module errors from `argon2`             | `node_modules` was copied from another machine. Delete it and `.next`, then `pnpm install`.                                                                            |
| Port 3000 already in use                       | `pnpm dev --port 3001`, and set `AUTH_URL` in `.env` to match.                                                                                                         |

**Do not copy `node_modules/` or `.next/` between machines.** They contain compiled binaries
and build output for one platform. Delete both and run `pnpm install` on the new machine.

`.env.example` boots as-is with `AI_ENABLED=false`; only `AUTH_SECRET` should be
replaced with real entropy (`openssl rand -base64 32`). Environment variables are
validated at server startup — a missing one fails the boot with a named error rather than
surfacing later.

### Turning the AI layer on

Two providers are supported. Which one is a configuration choice, not an architectural
one: schema validation, grounding, provenance and the refusal to render what cannot be
verified all live above the client, so they are identical either way.

Restart the server after any change — `.env` is read once at boot.

**Anthropic**

```
AI_ENABLED="true"
AI_PROVIDER="anthropic"
ANTHROPIC_API_KEY="sk-ant-…"
AI_MODEL_SYNTHESIS="claude-opus-5"
AI_MODEL_COPILOT="claude-sonnet-5"
```

**Gemini**

```
AI_ENABLED="true"
AI_PROVIDER="gemini"
GEMINI_API_KEY="…"
AI_MODEL_SYNTHESIS="gemini-3.5-flash"
AI_MODEL_COPILOT="gemini-3.1-flash-lite"
```

The model names must match the provider — a Gemini deployment left on the shipped Claude
defaults is refused at boot with a named error rather than failing at the first
generation.

The two tiers deliberately use different models on the free tier, where quota is counted
**per model per day**: splitting them roughly doubles what a demo can spend, and the
copilot is the hungry one at six to eight model calls per question. A `429` whose
`quotaId` contains `PerDay` means that model's daily allowance is gone and waiting will
not help — switch to another `gemini-*` model, which has its own budget.

The key is server-side only and never reaches the browser — there is a test that scans the
built client bundle to prove it. What gets sent to the model is an evidence pack of masked
emails, record identifiers and computed figures; never a raw email, IP or card
fingerprint.

Cost is bounded three ways: generations are cached on a hash of the evidence they were
built from, so the same question is never billed twice and a stale answer cannot outlive
the numbers it describes; requests are rate-limited per user (`RATE_LIMIT_AI_PER_MIN`,
default 20); and context is capped at `AI_MAX_CONTEXT_TOKENS` (default 12,000).

Neither the unit nor the integration suite ever calls the model — the provider is stubbed
throughout, so `pnpm test` and `pnpm test:integration` cost nothing regardless of this
setting. The end-to-end suite branches on `AI_ENABLED` and asserts whichever behaviour the
deployment is actually configured for.

## Scripts

| Command                     | Purpose                                               |
| --------------------------- | ----------------------------------------------------- |
| `pnpm dev`                  | Development server                                    |
| `pnpm build` / `pnpm start` | Production build and serve                            |
| `pnpm typecheck`            | `tsc --noEmit`                                        |
| `pnpm lint`                 | ESLint, including the architectural import boundaries |
| `pnpm test`                 | Vitest unit suite (no infrastructure needed)          |
| `pnpm test:integration`     | Vitest against the seeded database                    |
| `pnpm test:e2e`             | Playwright end-to-end                                 |
| `pnpm risk:recompute`       | Rescore the dataset from the current rule set         |
| `pnpm ai:warm`              | Pre-generate the demo path's AI outputs (see below)   |
| `pnpm format`               | Prettier                                              |

## Governance and administration

`/rules` lists all fourteen rules in plain English with their thresholds, weights, firing
history and how often a human overturned a case that rested on them. A manager can tune a
threshold, and the **dry-run** answers the only question worth asking first: _this change
would have fired N times in the last 7 days instead of M_. The preview writes nothing.

A rule edit is versioned, audit-logged with a required change note, and **never rescores
history** — a stored score states what the rules said when it was computed, and restating
the past would destroy the record of why a decision was taken. Rescoring is a separate,
explicit action (`pnpm risk:recompute`).

`/admin/reset` (manager only, not in the navigation) puts the workflow back to its seeded
starting point — cases, decisions, notes, investigations, alert assignments, rule tuning
and cached AI generations — in well under a second. It does **not** regenerate the dataset;
that determinism is what makes a rehearsal reproducible. Use `pnpm db:reset` for that.

## Demo resilience

`pnpm ai:warm` pre-generates the demo path's AI outputs. Each one is keyed on its evidence
hash and stored, so if the provider is unreachable mid-demo the panels render
**genuinely generated** content — grounded and validated when it was made — behind a
visible "Cached" badge. Nothing is ever fabricated, and cached output is never presented
as fresh. With `AI_ENABLED=false` the warmer says so and exits.

`docs/DEMO_SCRIPT.md` has the run sheet, with timings and a fallback for every beat.

## Development surfaces

`/kitchen-sink` (development only) renders every primitive, token and state in both
themes. It is the visual regression check for the design system.

## Architecture

```
app/  →  server/  →  services/  →  domain/  →  types/
                  ↘  lib/
```

`domain/` is pure and has no I/O — that is what makes scores reproducible and unit
testable. These boundaries are enforced by ESLint `no-restricted-imports`, not by
convention: importing Prisma into `domain/`, or the AI SDK into a component, fails lint.

Full detail in `Architecture.md`. Engineering constraints in `Rules.md`.

## Data

All data is synthetic and is labelled as such in the interface. No real payment
credentials, no live API access, and no card numbers are stored at any point — payment
methods exist only as a fingerprint, last four digits and issuing country. Emails are
stored masked plus a hashed root for entity resolution; IP addresses are stored hashed
plus their /24 network.

The dataset covers 90 days: ~1,200 customers, ~900 devices and ~25,000 transactions with
diurnal and weekly seasonality, a ~4% failure rate and a ~0.3% dispute rate. Six risk
patterns are planted inside that traffic — a card-testing burst, a new-device high-value
payment, four accounts sharing one device, an impossible-travel pair, a category failure
surge and a chargeback cluster.

Planted records carry **no marker of any kind**: same identifier shapes, same fields, no
scenario column. The engine either discovers them or it does not. A seed-only manifest
(`prisma/seed-manifest.json`, git-ignored) records which records were planted, and is read
by the acceptance tests only — never by application code.

Runs are reproducible: the same `SEED_RANDOM_SEED` and `SEED_ANCHOR` produce a
byte-identical dataset.

## The risk engine

`src/domain/` is pure: no database, no framework, no clock, no randomness. It takes plain
typed inputs and returns plain typed outputs, which is what makes scores reproducible —
the same dataset and rule version produce byte-identical scores, verified in the tests.

Fourteen rules across velocity, amount, device, network, geography, payment method,
failure and chargeback categories each return a normalised severity plus the observed
value, the threshold, the baseline and the records that evidence it. `aggregate()` in
`domain/risk-engine/score.ts` is the only implementation of the scoring formula; the UI
and the AI tier read the stored result rather than recomputing it.

Thresholds live in the `Rule` table, so an operator can tune one without a redeploy. The
registry refuses to score if the code and the table have drifted apart.

## Swapping in a real payment source

`src/server/services/ingestion/` is the seam. `PaymentDataSource` defines the contract,
`SyntheticDataSource` implements it against the seeded database, and `normalize.ts` is the
only module that knows source-specific field names. A Razorpay adapter is a new
implementation of that interface — nothing downstream changes.
