# Memory — AI Risk Manager

Durable project state for continuing work in a new session. Not a copy of the specs —
read `PRD.md`, `Architecture.md`, `Rules.md`, `Phases.md`, `Design.md` for those.

---

## Current status

**Phase 6 (AI Risk Intelligence & Grounding) — complete and validated.**
Next: **Phase 7 — AI Investigation Copilot.**

The explanation layer exists end to end: evidence packs, prompts, the Anthropic client,
the grounding validator, provenance, caching, and the AI panels on the overview and the
transaction detail. It ships with `AI_ENABLED=false`, which is a supported configuration,
not a gap — every deterministic surface is complete and the panels say plainly that the
layer is off.

## Phase 6 — what was built

- **`src/ai/`** — `client.ts` (model from env, temperature 0.2, 30s timeout, one retry on
  transient failures only), `pack.ts` (prompt serialisation with `<untrusted_data>`
  wrapping), `grounding.ts` (the validator), `generate.ts` (one generation end to end),
  `brief.ts` / `explain.ts` (per-function wiring), `prompts/` and `schemas/`.
- **`EvidenceService.buildPack()`** — PORTFOLIO and TRANSACTION scopes, capped, sha256
  hashed, with a confidence computed from evidence completeness. Emails arrive masked; no
  raw contact detail reaches the model.
- **`lib/rate-limit.ts`** — did not exist; Architecture §14 had specified it. In-memory
  sliding window, which is the honest scope for a single process.
- **AI components** (`src/components/ai/`) — panel, claim, brief, explanation,
  insufficient-evidence, typed error states, disabled state, cached badge.
- **Routes** — `POST /api/ai/brief`, `POST /api/ai/explain`, both session + role + rate
  limited, returning typed codes.
- **Evidence chips now link customers, devices and alerts**, not only transactions — those
  routes exist since Phase 5, so a claim is one click from any record it cites.

## Phase 6 — validation

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build` — pass.
- `pnpm test` — **235 unit** (was 213; +22 grounding).
- `pnpm test:integration` — **102** (was 86; +16 evidence pack, pipeline, caching).
- `pnpm test:e2e` — **36** (was 30; +6 AI-disabled behaviour).
- Client bundle checked: no Anthropic SDK, no key material, no system prompt in
  `.next/static`.
- Real SDK boundary exercised with an invalid key: maps to `AI_UNAVAILABLE` in 496ms with
  a safe public message and no key material in the log.

## Phase 6 — decisions

39. **The model names a metric key; the server substitutes the figure.** Combined with the
    numeral cross-check, that makes "no AI-computed numbers" structural rather than an
    instruction the model is trusted to obey. Confidence works the same way — computed by
    `EvidenceService`, passed in, and overwritten on the way out.
40. **The cache is keyed on the evidence hash, not a dataset version.** The hash is the
    sha256 of the pack, so it invalidates itself when the underlying records change. There
    is no version to remember to bump and a brief cannot outlive its numbers. Withheld
    generations are never served from cache.
41. **A rejected generation is still persisted** (with `groundingFailures` and a
    `{ withheld: true }` output). The failure count is the metric that shows drift, and it
    only exists if rejected generations are stored. A provider call that never returned is
    *not* persisted — there was no generation, and the failure is in the log.
42. **The repair retry only unwraps, never edits.** It strips a prose preamble or a fenced
    code block and re-parses. Repairing the substance of a malformed answer would be the
    model's job done by us, with no record of what we changed.
43. **A claim citing one real record alongside a fabricated one is kept.** Partial support
    is still support. Only a claim whose *every* reference is unresolvable is dropped.
44. **`types/ai.ts` holds the rendered DTOs.** The lint boundary correctly rejected
    `components/**` importing `@/ai/**`; components receive validated, grounded output as
    props and have no route to the model, the prompts or the raw response.
45. **The brief loads client-side, against the grain of the rest of the app.** The
    deterministic overview must paint and stay usable whatever the provider does, so the
    brief streams into its own slot and its failure states are contained there (NFR-7).
46. **The explanation is requested, not automatic.** The decomposition above it is the
    authoritative answer; an analyst chooses to ask for a reading rather than every page
    view spending a generation.

## Phase 6 — known issues

- **No live-provider verification.** There is no API key in this environment, so two
  acceptance criteria are unverified: cold brief latency under 8s, and whether a real
  generation names ≥2 drivers matching the planted scenarios. Everything up to the
  provider boundary is covered by fixtures, and the boundary itself was exercised with an
  invalid key. `AiGeneration.latencyMs` is the instrument for the first once a key exists.
- **Rate limiting is in-memory.** It resets on restart and does not coordinate across
  processes. Architecture §17 describes the Postgres-backed counter a real deployment
  needs; `lib/rate-limit.ts` is the seam for it.
- **`AI_ENABLED=false` is the shipped default**, so the AI panels show the disabled state
  until a key is configured. That is the tested, supported configuration.

## Phase 5 — completed by the previous agent

- Investigation route skeleton at `/investigations/[subjectType]/[subjectId]` with a
  signals card and a flat graph list; alert detail linked to it.
- `GET /api/graph/CUSTOMER/[id]` over the existing bounded `expandEntity()`.
- `/customers` and `/customers/[customerId]` with basic identity and totals.
- Loading and error boundaries for the new routes.

## Phase 5 — completed in this session

- **Schema** (`20260822125836_add_investigation_workspace`): `Investigation` +
  `InvestigationNote`, `InvestigationStatus`/`InvestigationResolution` enums. Unique on
  `(subjectType, subjectId)`; created lazily on first write.
- **`audit.service.ts`** — did not exist. Append-only, no update/delete, accepts a
  transaction client so an audit entry commits with the change it records.
- **`investigation.service.ts`** — notes and status, each written in one transaction with
  its audit entry; transition table enforced server-side.
- **Domain** — `domain/investigation/related.ts` (why two payments are related, with the
  sentence that names it) and `domain/investigation/workflow.ts` (pure transition table).
- **Workspace rewrite** — real subject model for TRANSACTION / CUSTOMER / DEVICE (the
  previous loader returned "the latest transaction" for every subject type). Three panes:
  subject + alerts + signals · Timeline / Related / Graph / Evidence tabs · status and
  notes rail. Right rail is where the Phase 7 copilot will sit.
- **Customer profile** — lifetime and 30-day stats, quartile spend distribution, known
  geos, known devices with a shared-with count, 30-day peak-score trend, linked accounts,
  open alerts, recent payments.
- **Graph** — `expandForSubject()` shared by the API and the workspace; API now covers all
  three subject types with depth/limit clamped by schema and traversal.
- **Alert hand-off** — routes to the alert's own subject (a device alert opens the device),
  and only when that subject actually resolves.
- **Cleanup** — removed all 11 `as never` route casts (Rules §3). They were unnecessary:
  `typedRoutes` accepts template literals and query strings for routes that exist.

## Phase 5 — validation

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build` — pass.
- `pnpm test` — **213 unit** (was 188; +25 relatedness and workflow).
- `pnpm test:integration` — **86** (was 68; +18 Phase 5 acceptance).
- `pnpm test:e2e` — **30** (was 18; +12 investigation, workflow, customer profile).
- Acceptance verified: all contributing signals shown with value/threshold/baseline;
  scenario C's four accounts reached within 2 hops with edge types named; graph 38ms and
  ≤200 nodes; notes append-only (asserted structurally on the service's exports); status
  changes audited with actor and timestamp; VIEWER reads but is refused both write paths
  server-side.

## Phase 5 — decisions

33. **`Investigation` is a distinct model from `Case`.** The previous agent flagged this
    boundary rather than guessing, which was right. An investigation carries an analyst's
    working state on a subject; Phase 8's Case is created *from* one when a finding needs
    a decision and an evidence bundle. Notes are never attached to an implicit case.
34. **The record is created lazily, on the first note or status change.** Creating it when
    the workspace opens would mean a viewer writes rows by reading a page.
35. **Audit entry and change share one transaction.** An audited action that committed
    without its audit record is worse than one that failed.
36. **Reopening clears the resolution**, so a reopened investigation never carries a stale
    outcome. `NEW → RESOLVED` is refused: an outcome nobody reviewed is not a record.
37. **A device graph expands from one canonical root**, not from every account on the
    device merged by shortest depth — merging put every root at depth 0 with no incoming
    edge, losing the link types that are the whole point. The other accounts are reached
    through the SHARED_DEVICE links the graph already holds.
38. **Two bugs only the e2e suite could catch**, both fixed:
    - A `'use server'` module may export **only async functions**. Exporting an `IDLE`
      constant beside the actions made every note and status submission 500 at runtime
      while typecheck stayed green. The constant moved to `types/investigation.ts`.
    - `formRef.current?.reset()` was called during render rather than in an effect.

## Phase 5 — known issues

- **Phases.md says scenario B's transaction shows "all five contributing signals"; the
  calibrated engine records two** (`AMT_DEVIATION`, `DEV_NEW_HIGH_VALUE`), which matches
  the Phase 2 calibration note already in this file. The formulas were not changed to fit
  the doc. The test asserts the honest property instead: every signal the engine recorded
  is displayed, each with its observed value, threshold and baseline, and the count comes
  from the database rather than a limit in the view.
- **No force/radial graph layout.** Phase 5 task 3 suggests one; the graph renders as
  depth-grouped labelled rows. At a two-hop cap the question is "who else, and connected
  how", which a labelled list answers more legibly and without a charting dependency.
  Revisit if a later phase needs spatial structure.
- **No timeline window scrubber** (Phase 5 task 2). The timeline is capped at 120 events
  and ordered newest-first; a scrubber earns its place once a subject can exceed that.
- Anomaly-derived alerts store a series name in `entityId` (e.g. `travel`), a Phase 2 data
  quirk. The hand-off now checks the subject resolves before offering a link.

## Completed — Phase 4

- **Overview** — server-rendered deterministic portfolio posture for 24h/7d/30d URL
  windows: composite score/band/delta with component tooltip, real exposure and operating
  metrics, 30-day materialised trend, alert-derived emerging patterns and incident strip.
- **Alerts** — persisted queue with severity/status filters, dedup-fire badges, analyst+
  self-assignment through a role-checked route, and a detail page with What happened / Why
  it matters / Evidence / Recommended action sections. The hand-off opens the existing
  transaction evidence surface; the dedicated investigation workspace remains Phase 5.
- **Read/API boundaries** — added `server/queries/portfolio.ts`, `server/queries/alerts.ts`,
  and authenticated typed portfolio/alert endpoints. No scoring, data model, or AI logic
  was changed; overview values derive from persisted transactions, scores, anomalies,
  alerts and `PortfolioMetric` rows.
- **Navigation** — post-login root now lands on `/overview`; Overview and Alerts are live
  sidebar routes. Added loading and error states for all Phase 4 route segments.

## Phase 4 validation

- `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm format:check`, and `pnpm build` pass.
- Fresh seed + `pnpm risk:recompute` produced 24,957 scored transactions, 5,132 signals,
  18 alerts and all six scenarios in the top ten; `pnpm test:integration` passed
  (62 passed, 6 existing skips). Existing Playwright coverage was run against this data.

## Phase 4 decisions / known issues

- The trend deliberately reads materialised `PortfolioMetric`; window posture is derived
  from the persisted score/anomaly/transaction records at the dataset's latest timestamp,
  avoiding wall-clock drift in the deterministic demo.
- No Phase 5 investigation route was created. “Open investigation” hands off to the
  existing transaction evidence detail until the workspace arrives.

Signing in as a seeded operator gives a working console: transactions list with
server-side filter/sort/pagination, and a detail page showing the full score
decomposition. Alerts, cases, customers, anomalies, rules and trends are listed in the
sidebar but disabled — they arrive in later phases.

Engine run: 24,957 transactions scored in ~2.8s, 5,132 signals, 757 entity links,
301 clusters (largest 4), 27 anomalies, **18 alerts**. All six planted scenarios appear
in the top ten: E=1, D=2, C=3, A=4, B=7, F=9.

## Completed — Phase 3

- **Auth** — Auth.js v5 credentials + argon2id, JWT session carrying `{ sub, role }`,
  three seeded demo operators (one per role), timing-equalised failure path, generic
  failure message so the form is not an account-enumeration oracle.
- **Authorization** — `requireRole()` inside every loader; `lib/roles.ts` holds the pure
  hierarchy; middleware is cookie-presence only (it runs on Edge, where argon2/Prisma
  cannot load) and is explicitly defence in depth.
- **Shell** — `AppShell`/`Sidebar`/`TopBar`/`WindowSelector`/`PageHeader`, permanent
  "Demo dataset" badge, sign-out.
- **Transactions list** — TanStack Table v8 (core row model only; sort/filter/paginate are
  all server-side), URL-driven state via `nuqs`, filter toolbar, pagination, empty state.
- **Transaction detail** — score gauge, confidence meter, raw-score tooltip stating the
  published formula, and the `SignalRow` decomposition (observed / threshold / baseline /
  weight + evidence chips) per Design.md §14.
- **Routes** — `/login`, `/transactions`, `/transactions/[txnId]`, `/api/health`,
  `/api/session/sign-out`, plus loading/error/not-found states for each app route.
- **Tests** — 188 unit, 68 integration (authorization matrix, role gate, query
  filter/sort/pagination/latency), 18 Playwright e2e.

## Completed — Phase 2

- **`src/domain/stats/`** — mean, stdDev, zScore, percentile, ewma, rollingCount,
  rateShift, haversineKm, PSI; window helpers; baseline builders (personal baseline needs
  ≥5 observations, else portfolio fallback + reduced confidence).
- **`src/domain/risk-engine/`** — types, severity normalisation mappings, `score.ts`
  (the single implementation of PRD RS-1, plus band, confidence, exposure, customer and
  portfolio scores), registry with code↔DB consistency check, and **all 14 rules** at
  their published Architecture §5 weights.
- **`src/domain/anomaly/`** — 5 detectors (volume, failure-rate drift, geo PSI,
  new-device burst, chargeback CUSUM) + published classification thresholds.
- **`src/domain/graph/`** — link derivation (device / IP-24 / card fp / email root),
  cluster building, bounded 2-hop expansion.
- **Services** — `scoring` (+`scoring-context`), `alert`, `anomaly`, `graph`,
  `portfolio`, `rule-config`.
- **`scripts/recompute.ts`** (`pnpm risk:recompute`) with a 40-line Node loader
  (`scripts/loader.mjs`) providing `@/` alias + extensionless resolution — no TS-runner
  dependency.
- **Tests** — 181 unit (stats, scoring formula, all 14 rules fires/does-not-fire/boundary,
  registry, anomaly detectors, graph) + 37 integration (decomposition reconciliation,
  evidence resolution, scenario recall 6/6 in top 10, 2-hop linkage, dedup, budget).

## Completed — Phase 1

- **Full schema** (`prisma/schema.prisma`, migration `20260822071814_init_payment_domain`):
  all 22 models from Architecture §6. Money is `BigInt` paise; no PAN/CVV/card-number
  column exists; every FK declares an `onDelete` policy (Cascade on ownership edges,
  Restrict on anything pointing at a `User` or audit row).
- **Seeded PRNG** (`prisma/seed/rng.ts`): mulberry32 with label-forked streams, plus an
  `IdFactory` issuing collision-free prefixed IDs of one fixed shape per entity kind.
- **Generators** for customers, devices, payment methods, transactions, disputes/refunds
  and shared `world.ts` config. Traffic has diurnal + weekly seasonality, log-normal
  amounts per merchant category, Indian geo weighting, retries after failure.
- **Six scenarios** planted inside normal traffic, verified against the live database:
  A 40 attempts/11.7 min/70% declined · B 4.19x 30-day mean on a 6h-old device ·
  C 4 accounts in 38h on `dev_7f31`, one /24, ₹6,10,000 over 11 txns · D Mumbai→Jakarta
  6,218 km/h · E travel failures 21.1% in-window vs 5.5% overall · F 7 disputes over 14d
  sharing issuer/BIN country/city.
- **Ingestion seam** (`src/server/services/ingestion/`): `PaymentDataSource`,
  `SyntheticDataSource`, and `normalize.ts` as the only module aware of source field names.
- **`src/lib/db.ts`** Prisma singleton (hot-reload safe).
- **Tests**: 42 unit (reproducibility, scenario shapes, indistinguishability) +
  24 integration (schema constraints, seeded dataset, ingestion round-trip).

## Completed — Phase 0

- Next.js 15.5.23 (App Router) + React 19 + TypeScript 5.9 strict, pnpm 11.
- Strict TS: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`.
- ESLint flat config with the architectural boundaries from Rules §2 enforced as
  `no-restricted-imports` (verified rejecting real probe files, then removed):
  `src/domain/**` ↛ prisma/next/react/AI SDK/server/ai/lib-db;
  `src/components/**` ↛ prisma/AI SDK/`@/ai`/`@/server/services`/`@/lib/env`/`@/lib/db`;
  `src/app/**` ↛ prisma. Also `no-console`, no `any`, no non-null assertion, no TS enums.
- `src/lib/`: `env.ts` (Zod, boot-time), `errors.ts` (AppError hierarchy + closed code
  enum), `logger.ts` (structured JSON + PII masking), `money.ts` (bigint paise),
  `format.ts` (Intl-based), `utils.ts` (`cn`).
- `src/types/index.ts`: `ErrorCode`, `RiskBand`, `AlertSeverity`, `Role`, `ApiResponse`, `Page`.
- `src/app/globals.css`: full Design.md token set, dark default + `[data-theme='light']`,
  mapped into Tailwind v4 via `@theme inline`.
- 11 primitives in `src/components/primitives/` + barrel: button, badge, card, table,
  tabs, dialog, tooltip, sheet, skeleton, input(+label/error), select.
- `/kitchen-sink` (dev only, 404s in production) rendering every primitive, token, band
  and state in both themes.
- `src/instrumentation.ts` imports env so a bad variable fails server boot.
- `next.config.ts`: security headers + CSP, `outputFileTracingRoot` pinned.
- `docker-compose.yml` (postgres:16), `.env.example`, `README.md`.
- 27 unit tests (money, env, logger) — all passing.

## Important decisions — Phase 3

26. **Two CSP bugs were found by the e2e suite, not by inspection.** Both are recorded in
    Architecture §10 because they will recur:
    - `script-src` without `'unsafe-eval'` breaks *all* client hydration in `next dev`
      (React Refresh evaluates strings). The console silently became read-only: filters,
      sorting and sign-out did nothing, while server-rendered navigation still worked, so
      it looked fine in a screenshot. Now scoped to development only; production keeps the
      strict header, verified against a production build.
    - `form-action 'self'` blocks the redirect a form submission produces, even
      same-origin. Sign-out therefore moved to `POST /api/session/sign-out` + client
      navigation rather than weakening the header.
27. **Sign-out is a route handler, not a server action.** `signOut({ redirect: false })` in
    a server action did not clear the cookie; the route handler does, verified directly.
28. **Session role is validated, not trusted.** The JWT is external input, so the role is
    checked against the known set and falls back to `VIEWER`.
29. **Table rows navigate via a real `<Link>` in the ID cell**, not `role="link"` on the
    `<tr>`. Native keyboard focus, new-tab, and correct announcement; the row-level click
    is a mouse convenience layered on top.
30. **`lib/roles.ts` and `lib/window.ts` exist because of import boundaries.**
    `roleSatisfies` in `guard.ts` dragged the whole auth runtime into unit tests, and the
    window helpers in the `'use client'` selector could not be called from a server page.
    Both are now pure modules.
31. **Unbuilt navigation is shown but disabled.** The sidebar renders the full Design.md
    §11 information architecture with future entries carrying no href, so nothing can
    navigate to a route that would 404.
32. **`typedRoutes` is on**, which is why dynamic hrefs are built as template literals and
    the post-login `next` is rebuilt from a slice rather than passed through — that also
    keeps it same-origin by construction.

## Important decisions — Phase 2

17. **`asOf` is the newest transaction, not the wall clock.** Two runs seconds apart would
    otherwise disagree about how old a device is. Verified: three consecutive runs
    (including a full reseed) produce byte-identical score, signal and alert hashes.
18. **Chargeback rules evaluate as of the scoring run, every other rule as of the
    transaction.** Disputes arrive weeks late; asking "was one already open when this
    payment happened" would make CB_HISTORY and CB_COHORT_RISK permanently silent.
19. **`evaluate(context, params?)`** — params default to the rule's own but the scoring
    pass passes the tuned set from the `Rule` table, so "the DB row is the configuration"
    is actually true rather than aspirational.
20. **Alert queue is four stages**: dedup → budget → correlation → ranking (documented in
    Architecture §5). Two deliberate deviations, both recorded there:
    - Ranking is lexicographic (severity, peak score, exposure), not literal
      `severity × exposure`, which zeroes out every finding below the exposure floor.
    - Correlation by subject is an extra stage beyond the documented per-rule dedup;
      without it one card-testing account produces four queue items.
21. **Only loss-bearing anomalies (failure rate, chargeback) can raise Critical.** Volume,
    geo-mix and device-burst anomalies are context and go to the digest — a busy Saturday
    must not outrank a compromised BIN range.
22. **Clusters require links of strength ≥0.5.** Subnet links (0.35) are kept in the graph
    for investigation but excluded from clustering: coincidental /24 pairs chain
    transitively and merged 546 unrelated accounts into one meaningless component.
23. **Cohort rules need lift, not just count.** A 14-day dispute count of ≥3 also requires
    the attribute's dispute rate to be ≥5× the portfolio rate and its reach ≤500 payments.
    At 3× a low-volume city cleared the bar by luck.
24. **Three seed defects were found by the engine and fixed in the generator, not tuned
    around** — this is the important one for future phases:
    - Cities were drawn per transaction, so customers teleported. Now they take multi-day
      trips. `GEO_IMPOSSIBLE_TRAVEL` went from 93 false positives to exactly 1 (scenario D).
    - Device `firstSeenAt` was independent of use. Now derived from first actual usage
      (minus a 30-minute fingerprint lead).
    - Dispute/refund rolls happened on transactions too recent to have matured.
25. **Two schema additions** (both additive, both recorded in Architecture §6):
    `Anomaly.scope` (which series a finding came from) and `Signal.groupKey` (the shared
    attribute a set-level finding is about), plus `EntityType.RULE` and `EntityType.COHORT`.

## Important decisions — Phase 1

9. **Prisma pinned to 6.x, not 7.** Prisma 7 removes `url = env(...)` from the schema and
   requires a driver adapter (`@prisma/adapter-pg` + `pg`). Prisma 6 matches the documented
   design (Architecture §15 `DATABASE_URL`, plain singleton in `lib/db.ts`) with no extra
   dependencies. Contained migration if it ever needs upgrading.
10. **Seed runs on Node's native TypeScript stripping** (`node --env-file=.env
    prisma/seed/index.ts`) — no `tsx`/`ts-node` dependency. Two consequences: seed modules
    must use explicit `.ts` import specifiers (`allowImportingTsExtensions` is on), and
    **TypeScript parameter properties are unsupported** in strip-only mode — write the
    field and assign it in the constructor body.
11. **`SEED_ANCHOR` env var added** (documented in Architecture §15 and `.env.example`).
    All timestamps are generated backwards from it. Unset anchors to the start of the
    current UTC day so demo data always reaches today; pinned makes a run reproducible on
    any date. The reproducibility tests pin it.
12. **Device sharing is capped at two customers in baseline traffic.** 900 devices across
    1,200 customers: 600 sole owners, 300 devices shared by exactly two. This leaves
    `dev_7f31` (4 customers) as the *only* device in the dataset used by 3+ customers, so
    the Phase 2 device-sharing rule has a clean signal and no baseline false positives.
13. **Disputes and refunds only roll on transactions old enough to have matured.** Rolling
    on everything and discarding events that fall past the anchor silently halved the
    realised rate; now disputes land at 0.29% and refunds at 1.14%, on spec.
14. **Scenario E draws failures at 24%** so the blended in-window rate (including ordinary
    traffic) steps to ~22% as specified.
15. **The seed clears and reloads rather than running inside one transaction.** A 25k-row
    bulk load exceeds any sensible interactive-transaction timeout, and the seed is
    idempotent, so a failed run is fixed by re-running it.
16. **Integration tests are a separate suite** (`vitest.integration.config.ts`,
    `pnpm test:integration`) so `pnpm test` needs no database.

## Important decisions — Phase 0

1. **`ANTHROPIC_API_KEY` is conditionally required** — only when `AI_ENABLED=true`, and an
   empty string counts as absent. This is what lets `.env.example` boot as shipped and
   keeps Rules §0.4 (product works with AI off) true from day one.
2. **Env validation runs from `src/instrumentation.ts`.** Nothing else imports env yet, so
   without this the "fails the boot" criterion would not actually hold.
3. **Auth will be Auth.js credentials, not Clerk** — as decided in Architecture §2. Not yet
   installed; arrives in Phase 3.
4. **Design.md token corrections (applied to both the CSS and Design.md).** Six values
   failed WCAG AA at 11px badge text and were darkened/lightened to the nearest passing
   value: dark `--risk-critical` `#E14B4B`→`#E75757`, dark `--text-tertiary`
   `#657283`→`#7B8899`, light `--text-tertiary` `#6E7C8E`→`#606E80`, light `--risk-low`
   `#14804F`→`#0F7245`, light `--risk-elevated` `#A97B08`→`#8A5F00`, light `--risk-high`
   `#C25617`→`#AD4809` (plus matching `--danger`/`--success`/delta tokens). All bands now
   measure 4.83–6.66:1. Design.md §20 mandates AA, so the requirement beat the sample values.
5. **`--overlay` token added** for the dialog/sheet backdrop; components must contain no
   colour literals (Rules §14) and an arbitrary `rgb()` class violates that in spirit.
6. **Prettier does not touch the five spec documents** (`.prettierignore`). It reflowed
   their tables once; content survived intact but the diffs are noise.
7. **`server-only` is stubbed in Vitest** via a resolve alias (`tests/stubs/server-only.ts`),
   with test env values supplied in `vitest.config.ts` so the suite never depends on a
   developer's local `.env`.
8. **Fonts use CSS stacks, not `next/font`** — Inter/JetBrains Mono with system fallbacks.
   Avoids a build-time network fetch; revisit if the exact faces become important.

## Deviations from the documents

- **Docs live at the repo root, not `docs/`** as drawn in Architecture §14. They are
  referenced by root path throughout the session and by `Memory.md`; moving them would
  break those references for no benefit.
- **ESLint uses flat config (`eslint.config.mjs`)**, not the `.eslintrc` named in Phases
  Phase 0. Flat config is the supported format for ESLint 9; the boundaries are identical.
- **Next 15.5.23** was pinned deliberately; `next@latest` installs 16, which the
  architecture does not specify.

## Known issues — Phase 3

- **`pnpm db:seed` clears scores.** It deletes `RiskScore`/`Signal`/`Alert`, so the UI
  shows empty score columns until `pnpm risk:recompute` runs. Always run both.
- **No icon-rail sidebar.** Design.md §19 collapses the sidebar to a 56px rail between
  1024 and 1280px; it is currently hidden below 1024px instead. With one navigable route
  this is tolerable, but the rail should be built when Phase 4 adds more destinations.
- **Never run `pnpm build` while `pnpm dev` is running.** They share `.next`, and the
  production build leaves the dev server throwing `Cannot find module './NNN.js'` on every
  request. Stop dev, or `rm -rf .next` and restart, if that appears.
- **Playwright screenshots via the in-app browser pane are unreliable after scrolling**
  (stale frames) and `document.hasFocus()` is false there, so keyboard focus cannot be
  checked that way. The e2e suite is the reliable check for both.

## Known issues

- **`prisma migrate reset` is blocked for AI agents.** Prisma refuses it without
  `PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION` set to the user's exact words of consent,
  because it irreversibly destroys the database. It was run once with consent and
  completed in 6s; a future session must ask the user again rather than setting that
  variable on its own.
- `pnpm install` prints an `ERR_PNPM_IGNORED_BUILDS` warning on a fresh clone until
  `pnpm approve-builds` runs once; approvals are recorded in `pnpm-workspace.yaml` under
  `allowBuilds` (sharp, unrs-resolver, prisma, @prisma/engines, @prisma/client).
- Prisma prints a Node-version warning (it allowlists 20/22/24; this machine runs 26).
  Everything works; the check is a naive allowlist.
- No `src/domain/` directory exists yet. The lint boundary for it is configured and
  verified; it simply has no files until Phase 2.

## Commands

```bash
pnpm install && pnpm approve-builds        # first run only
npx playwright install chromium            # first run only, for the e2e suite
docker compose up -d db                    # postgres:16, container ai-risk-manager-db
cp .env.example .env                       # replace AUTH_SECRET; AI_ENABLED=false boots fine
pnpm db:migrate && pnpm db:seed            # ~5s for the full dataset
pnpm risk:recompute                        # REQUIRED after any seed, or scores are empty
pnpm dev                                   # dev server registered on port 3200
pnpm typecheck && pnpm lint && pnpm test && pnpm format:check
pnpm test:integration                      # requires a running, seeded database
pnpm test:e2e                              # Playwright; starts a dev server if needed
```

Sign in with `priya@demo.test` / `arjun@demo.test` / `neha@demo.test` and the value of
`SEED_DEMO_PASSWORD` (default `demo-analyst-2026`).

`/kitchen-sink` is the design-system verification surface (development only).
`prisma/seed-manifest.json` (git-ignored) lists the planted scenario IDs; tests read it,
application code never does.

## Engine calibration notes

- The published curve (K=42) puts Critical just above raw 78 — effectively the whole heavy
  end of the rule set saturating together. Two strong signals reach High (60), not Critical.
- Scenario B scores 60: `AMT_DEVIATION` (16) + `DEV_NEW_HIGH_VALUE` (22) both saturated.
  Because the exposure floor is score ≥70, B contributes ₹0 exposure despite being ₹2.8L.
  That gap between the High band (60) and the exposure floor (70) is in PRD §6.1 as
  published; it was left alone rather than quietly adjusted.
- Two unplanted findings legitimately appear in the top 10 (ranks 6 and 10) — established
  customers on brand-new devices. That is the engine working, not noise.

## Dataset shape (as loaded)

1,214 customers · 912 devices · 2,269 payment methods · 24,958 transactions (4.5% failed)
· 73 disputes · 284 refunds · 90-day window. Only `dev_7f31` is used by 3+ customers.

## Phase 7 — AI Investigation Copilot (complete)

Eight read-only tools in `src/ai/tools/definitions.ts`, dispatched by a typed `switch` in
`handlers.ts`. Every tool is Zod-validated, row-capped (100 list / 50 similar / 50 alerts /
80 timeline / 60 signals / depth 2), and re-checks `requireRole('VIEWER')` at the handler —
not only at the route. `list_transactions` and `get_signals` refuse an unscoped call.
Invalid arguments come back to the model as `TOOL_ERROR: …` text rather than throwing, so a
guessed parameter costs one turn instead of the whole answer.

Tool output is escaped at the `runTool` boundary (`<`/`>` → `\u003c`/`\u003e`), so a value
stored in a city or an alert title cannot forge a `</untrusted_data>` tag.

`src/ai/copilot.ts` runs the loop: max 6 iterations, ~12k-token budget by character count,
truncation disclosed rather than silent. `packFromEvidence()` builds a synthetic
`EvidencePack` from exactly what the tools returned, so `groundOutput()` is reused unchanged
and the citable set is the retrieved records — nothing half-remembered survives. Dropped
claims are reported honestly through to the footer.

`src/ai/investigate.ts` reuses `runGeneration()` end to end; scope figures are named by the
model and substituted server-side from the pack. `alternativeExplanations` is `.min(1)` at
the schema, so a one-sided finding cannot be constructed.

### Decisions worth carrying

- **The SSE stream carries events, not tokens.** Grounding runs over a complete answer
  before anything renders (Rules §7.2), so partial prose could never be shown safely. Tool
  events stream live; one validated answer arrives whole. A claim shown once has been
  believed even if retracted a second later.
- **Three outcomes are structurally distinct** (`ANSWERED` / `INSUFFICIENT_EVIDENCE` /
  `OUT_OF_SCOPE`) in the schema, the DTO and the renderer, so a refusal cannot render as a
  finding.
- **Synthesis is generated on request, not on page load** — cost, and because auto-running
  it implies the machine concluded before the analyst looked.
- `buildEvidencePack` gained a CUSTOMER/DEVICE branch (`buildSubjectPack`); TRANSACTION and
  PORTFOLIO are unchanged.
- The evidence-ref regex is `^(txn|cust|dev|pm|dsp|alr|sig)_[a-z0-9]+$` — a *single*
  underscore. Test fixtures with `txn_fake_1` fail schema validation, not grounding.

### Coverage gap, stated plainly

E2E runs with `AI_ENABLED=false`, so the copilot's happy path — streaming trace, then a
rendered answer — is covered by the integration tests of the loop, not by e2e. What e2e
proves is that both AI surfaces state they are off, offer no input, and that both endpoints
return `AI_UNAVAILABLE` with nothing resembling an answer in the body. Adding a test-only
enable flag was rejected: Rules forbids hidden scenario flags, and this is the same class.

## Phase 8 — Cases, Recommendations & Human Decision (complete)

The loop closes here: AI recommends, a human decides, the decision is immutable and
auditable.

`src/domain/case/workflow.ts` holds the rules — `outcomeOf`, `statusAfter`,
`requiresRationale`, `caseId(year, seq)`. Pure, so the service and the UI read one table.
`ESCALATE` deliberately does **not** resolve a case: escalating hands it to someone more
senior, it does not conclude it.

`case.service.ts` opens a case with `CASE-YYYY-NNNN` and freezes its evidence.
`recordDecision` writes the `Decision` row, moves the case and audits — in one
transaction. There is no update and no delete anywhere in the module, and a test asserts
its exported surface contains no `update|edit|delete|remove`.

### Decisions worth carrying

- **The snapshot is the whole `EvidencePack`, not a projection.** Storing a summary would
  make "byte-identical to what was shown" a claim rather than a property, and would leave
  the recommendation nothing faithful to ground against. The query layer projects it for
  display; `EvidenceBundleView` is the reading, never the record.
- **The recommendation reasons over the frozen bundle**, not live data. Advice that
  silently changed under a rescore would make the audit trail a lie.
- **`recommendAction` is ANALYST, not VIEWER.** A recommendation exists to be decided on;
  someone who cannot record a decision has no use for one.
- **Two clicks, never one.** The decision bar arms on the first click and commits on a
  second, explicitly labelled one ("Record approve in my name"). All four options are
  equal-weight outlined buttons, none is the page's primary action, and nothing is
  auto-focused (Rules §14). The `h-0.5 bg-line-strong` divider above the bar is a required
  design element, not decoration.
- **`DecisionSection` composes the recommendation and the decision bar** so the decision
  records *which* recommendation was on screen. Wiring that through the page would have
  left the link to chance.
- **A correction is a new decision.** Both stay visible; the newest governs and the rest
  render as `Superseded`.
- False positives per rule are counted from frozen bundles, not live signals — the
  question is which rule's evidence a human overturned, and rescoring must not rewrite
  that history. This feeds Phase 9.
- Case-number allocation counts existing rows and retries on a unique violation rather
  than taking a lock. Right for one process; a multi-writer deployment wants a real
  sequence (Architecture §17).
- `runGeneration` gained `caseId` and now returns `generationId`, so a generation can be
  attached to a case and cited by the decision taken against it.

### No auto-execution, proved rather than asserted

`tests/unit/case/no-auto-execution.test.ts` scans the whole of `src/`: no outbound network
call outside `ai/client.ts`, no function pairing an action verb with a payment noun, no
domain-table write from `src/ai/**`, and exactly one module that writes `Decision` — with
`create` only. Match on verb *and* noun: a verb-only pattern flags `CHARGEBACK_SATURATION`
and `threshold` while missing the real thing.

### A pre-existing test-isolation defect, fixed

The Phase 5 e2e "analyst can move the status" passed once and failed on every rerun: the
investigation kept its `INVESTIGATING` status, and that status offers no transition back
to itself. Cases have the same shape of problem (one open case per subject). Both are the
product working correctly, so the fix went in the harness —
`tests/e2e/global-setup.ts` clears cases and investigations before the run, and
`cases.spec.ts` clears between its own tests. The seed creates neither, so this restores
the seeded state exactly. Two consecutive full e2e runs now pass.

## Duplicate-key defects found in the browser (fixed)

Three React "two children with the same key" warnings, each a real data defect rather than
a keying mistake. In all three the key was right — the data was not a set when it should
have been.

1. **Duplicate evidence refs on a signal.** `VEL_BURST_10M`, `FAIL_BURST`,
   `VEL_DAILY_SPIKE` and `AMT_CLUSTER_SMALL` list the subject transaction and then a window
   of related ones that already contains it. **1,301 of 5,132 stored signals (25%)** carried
   a repeat. Fixed at the engine choke point — `evaluateAll` deduplicates on the way out —
   so one change covers all fourteen rules rather than fourteen edits that can drift.
2. **Duplicate `contributingFindings` on an alert** (1 of 18 alerts), keyed by its own text.
3. **The same finding listed once per payment in a case's evidence bundle.** A rule fires
   per transaction, so a busy customer carried `CB_COHORT_RISK` with identical wording up to
   **32 times**; 180 of 942 customers were affected. This was the worst of the three: it
   read as 32 findings rather than one that recurred, overstating the evidence a decision
   is taken on. `buildSubjectPack` now rolls up by `(ruleId, label)` into the `fires` field
   that already existed for exactly this, keeping the most severe observation, and the
   bundle renders "fired on n payments".

`src/lib/refs.ts` (`distinctStrings`) replaced three divergent copies of the same JSON
coercion across the query modules, and is the boundary guarantee for rows already stored.
Model-authored lists (`humanMustVerify`, `insufficientEvidence`, `recommendedFocus`,
`alternativeExplanations`, copilot `missing`) go through it too — a model repeating itself
is the same defect class, and those lists are keyed by their own text.

Regression tests: `registry.test.ts` asserts no rule emits a repeated ref;
`ai-pipeline.test.ts` asserts a subject pack's findings are distinct and carry a fire count.

**Operational gotcha:** never run `pnpm build` while `next dev` is serving on 3200 — they
share `.next`, and the dev server is left in a state where most of the e2e suite times out.
A run that fails wholesale right after a build is this, not a regression. Stop the dev
server, `rm -rf .next`, then rerun.

## Phase 9 — Rules Governance, Trends & Anomaly Feed (complete)

`/rules` lists all fourteen rules with the description the **code** ships with — name,
description, category and severity are read from the registry, never from the editable
row, so the text cannot drift away from what the rule does. Weight, params and `enabled`
come from the row, because those are the operator's.

`rule-governance.service.ts` holds the two guarantees:

- **An edit never rewrites history.** `updateRule` bumps `version`, writes an audit entry
  with the note and a before/after, and touches no score or signal. Verified by asserting
  the signal count and the sum of all scores are identical across an edit.
- **A dry-run mutates nothing.** It re-evaluates one rule over context rebuilt exactly the
  way the scoring pass builds it. A snapshot of signals, scores, the rule row, alerts and
  anomalies is byte-identical across a dry-run.

**The check worth keeping:** dry-running a rule with its own params reproduces the stored
count exactly — verified for all fourteen (VEL_BURST_10M 36=36, CB_HISTORY 150=150, …).
That is what makes the preview trustworthy; a preview computed differently from the real
thing would be worse than none. ~500ms per rule against 2,683 payments, well inside the 5s
budget.

### Decisions worth carrying

- **Params are a patch, not a replace.** Overrides merge over what is stored, so omitting a
  parameter leaves it alone. Unknown keys are rejected — a threshold an operator believes
  they tuned but which the engine ignores is worse than no editor.
- **Windows anchor to the dataset's newest day, not the wall clock** (`fires7d`, trends,
  dry-run `asOf`), so a seeded demo does not quietly empty out as it ages.
- **Charts are hand-rolled SVG, not Recharts.** `Design.md` §6 names Recharts; Phase 3
  already shipped `risk-trend-chart.tsx` as plain SVG and I kept that. It satisfies every
  rule in §6 (horizontal grid only, zero-based axis, no gradients/donuts, captions stating
  the comparison) with no client dependency. Deviation from the doc, deliberate.
- **Geo bars rank by high-risk *share* of a city's own volume**, not raw count — ranking by
  count puts the biggest city first every time and says nothing.
- Anomaly types map to the planted scenarios: VOLUME_SPIKE, FAILURE_RATE_SHIFT,
  CHARGEBACK_STEP, NEW_DEVICE_BURST (27 findings, none classified NORMAL).
- `loadWorldIndex` was exported from `scoring.service` so the dry-run builds context the
  same way rather than growing a second, divergent loader.

### Test gotchas hit

- `innerText` returns **CSS-transformed** text, so `text-micro uppercase` labels come back
  as `WEIGHT`, not `Weight`. Assert case-insensitively.
- Rule editors are per-rule and expose only their own parameters — `.first()` opens
  whichever rule sorts first (`AMT_CLUSTER_SMALL`), which has no `minAttempts`. Scope with
  `page.locator('li', { hasText: RULE })`.
- There is no `/api/transactions` route; the API surface is
  `ai · alerts · anomalies · auth · graph · health · portfolio · rules · session`.

## Phase 10 — Hardening, Testing & Demo Polish (complete)

### Security sweep

- **Every boundary is guarded**, verified two ways. `tests/integration/authz-matrix.test.ts`
  runs 3 roles × 19 entry points × allow/deny at runtime;
  `tests/unit/security/no-unguarded-reads.test.ts` walks the filesystem so a *new* route
  can't be missing from both. Three routes are public by design and each carries a stated
  reason (health, sign-in, sign-out).
- **`/api/ai/copilot` and `/api/ai/investigate` moved VIEWER → ANALYST** to match the role
  matrix in Architecture §12. The copilot UI now takes `canUse` and says plainly that it is
  an analyst tool, rather than offering a control that 403s on click.
- **Log masking verified against a real dump**, not just the masking helpers: a
  whole-object log with email, IP, key, password and fingerprint produces output with none
  of them, and prompts/model output never serialise at all. Captures **stderr as well as
  stdout** — warn/error go to stderr, and an earlier version of the test silently captured
  nothing.
- Repo scan: no hardcoded secrets (only test fixtures), no `@anthropic-ai/sdk` or `@/ai/*`
  in any client component, and no `anthropic` string in `.next/static`.

### A guard I added and then reverted

I put `requireRole('VIEWER')` inside `expandForSubject` after the matrix flagged it. That
broke `pnpm ai:warm` and `pnpm risk:recompute`: pulling next-auth into a shared service
means offline tooling can't import it (`next/server` won't resolve under the script
loader), and those jobs have no session anyway. Reverted.

**The layering, stated once:** *routes, actions and query modules guard; services are
trusted.* Services are called from both request paths and offline jobs. `graph.service`,
`case.service`, `scoring.service` and `rule-governance.service` all follow this.

### Determinism fix found by e2e

The overview's alert lists reordered between two identical requests — three CRITICAL alerts
tied on severity, exposure and timestamp. Every figure matched; only the order moved. Added
a trailing `{ id: 'asc' }` to alerts, portfolio patterns/incidents, the case list, the case
board and the anomaly feed. A queue that reshuffles on refresh reads as a bug even when the
data is right.

### Demo reset

`/admin/reset` (MANAGER, deliberately not in the nav) clears cases, decisions, notes,
investigations, alert assignments, rule tuning and cached AI generations — **69ms**, against
a 30s budget — and leaves the synthetic dataset completely untouched. That distinction is
the point and is stated on the page: reproducibility comes from the dataset not moving.
`pnpm db:reset` is still the way to rebuild the world. The reset writes itself to the audit
trail it just cleared, so the trail is never empty and always names who cleared it.

### Demo resilience

`pnpm ai:warm` pre-generates the demo path's outputs through the *same* pipeline, so
anything failing grounding is withheld exactly as it would be live. Served later from
`AiGeneration` behind the existing "Cached" badge — genuinely generated, never fabricated,
never presented as fresh. Exits with a clear message when `AI_ENABLED=false`.

### Performance

The graph and all four charts are **server components** — no client chart library, nothing
to dynamic-import, first-load JS 149–163 kB. 53 indexes cover the hot paths. Dry-run ~500ms
against 2,683 payments.

**Known scale limit:** `falsePositiveCountsByRule()` loads every evidence bundle's full
snapshot JSON to count rule ids, and `/rules` calls it on each view. Fine at demo scale;
a real deployment wants a counter column or a JSON-path aggregate.

### Test-harness fix

`vitest.integration.config.ts` had no `env` block — the suite only had an environment
because instantiating PrismaClient loads `.env` as a side effect, so a test file that
imported the logger *before* a PrismaClient failed at module load. Env is now declared
explicitly, with `DATABASE_URL` read from `.env` in the config.

### Docs

`README.md` updated (status, governance/admin, demo resilience, new scripts).
`docs/DEMO_SCRIPT.md` is the run sheet: 13 beats with timings, a fallback for every one,
and the five questions worth pre-answering. The rule for fallbacks — *if something is not
there, say what is there instead* — is the same standard the product holds itself to.

## Status: all ten phases complete

260 unit · 157 integration · 59 e2e · typecheck, lint, format and build clean.

## Windows portability pass

Handed the project to someone on a Windows laptop. What actually needed fixing:

- **Two source-scanning tests would have failed on Windows only.**
  `no-auto-execution.test.ts` and `no-unguarded-reads.test.ts` build paths with `join()`
  (backslashes on Windows) and compare them against `'src/...'` literals. Both now
  normalise to forward slashes at the one place paths are produced. This is the worst
  class of portability bug — it fails on her machine, passes on mine, and *looks like a
  real finding* rather than a path problem.
- **`.gitattributes` with `eol=lf`** plus `endOfLine: "lf"` in `.prettierrc`. Without it a
  Windows checkout with `core.autocrlf=true` rewrites every file to CRLF and
  `pnpm format:check` fails on all of them, which reads as "the project is broken".
- `engines: node >=22.6.0` — the scripts need `--env-file` and native type stripping.
  Deliberately **no** `packageManager` pin: corepack would try to fetch that exact pnpm and
  fail on a machine with a different one.
- README gained a PowerShell setup path (`Copy-Item` rather than `cp`), a PowerShell
  one-liner for `AUTH_SECRET` where OpenSSL is absent, `playwright install chromium`, and a
  troubleshooting table.

**Checked and fine:** `argon2` ships a `win32-x64` prebuild, so no Visual Studio build tools
are needed. `docker-compose.yml` uses a named volume, not a host bind mount. The script
loader resolves via URLs. `path.join(process.cwd(), …)` for the seed manifest. `&&` inside
package.json scripts runs through `cmd.exe`, so it works even on PowerShell 5.1.

**Handover hazard worth remembering:** `node_modules` is 1.4 GB with a darwin-arm64 argon2
binary and `.next` is 551 MB of machine-specific build output. Copying either across
platforms produces a confusing native-module error at sign-in. The zip excludes both; a
clean `pnpm install` from it was verified end to end (deps, Prisma client generation,
typecheck).

## Running with AI enabled

The e2e AI suite used to assert `AI_ENABLED=false` unconditionally, so switching AI on made
ten tests fail for the wrong reason. `tests/e2e/ai.spec.ts` now has two halves that assert
opposite things and branch on the real value — `playwright.config.ts` reads `AI_ENABLED`
out of `.env` the same way `vitest.integration.config.ts` reads `DATABASE_URL`, so the
tests branch on what the dev server is actually running with rather than on a guess.

The AI-on half checks what only a live call can: a brief generates, every driver cites a
well-formed record id, provenance (model, evidence hash, confidence) is present, a repeat
request comes back `cached: true` with the same hash, and switching AI on does **not**
widen who may spend a model call (viewer still 403s on `/api/ai/recommend`).

Unit and integration suites stub the provider throughout and cost nothing either way.

`docs/AGENT_SETUP.md` now provisions the key. The parts worth keeping if it is rewritten:
the agent is told to ask for the key rather than invent one or scavenge it from another
project on the machine, never to echo it anywhere but `.env`, and never to retry a failing
model call in a loop. It is also told that "this analysis could not be verified against
source records and was withheld" is **correct behaviour**, not a failure — otherwise an
agent will treat the product's core guarantee as a bug and try to disable it.

## Multi-provider AI layer (Anthropic + Gemini)

Added because the demo had to run on a Gemini free-tier key. Which provider is now a
configuration choice; **no guarantee changed**, because grounding, schema validation,
provenance and the refusal to render unverifiable claims all live above the client.

- `src/ai/provider.ts` — the neutral shapes: `ConversationTurn`, `ToolCall`, `ToolResult`,
  `ToolDefinition`, `AiProvider`. Deliberately the small intersection of what the two
  vendors offer; anything vendor-specific leaking through here is what made the loop
  immovable before.
- `src/ai/providers/{anthropic,gemini}.ts` — adapters. `client.ts` selects on
  `AI_PROVIDER` and keeps its old public surface.
- **The copilot loop was the real work.** `copilot.ts` was written directly against
  Anthropic `tool_use`/`tool_result` blocks (9 references) and its test constructed them.
  Both now use the neutral shapes.
- `toolDefinitions()` emits `parameters` rather than `input_schema`.

### Gemini specifics worth remembering

- **No SDK.** One endpoint and two response shapes over `fetch`; a client dependency for
  that would be a lot of code to carry and to keep out of the browser bundle.
- **System prompt is `systemInstruction`**, not a top-level field.
- **Tool calls are `functionCall`/`functionResponse` parts correlated by *name*, not id**,
  and there is no tool role — results are replayed as a `user` turn. Ids are synthesised
  in the adapter so the copilot's trace can still tell two calls to the same tool apart.
- **`stripUnsupported()`** removes `$schema`, `additionalProperties`, `default` and the
  exclusive bounds, which Gemini's function-declaration schema rejects. Safe because the
  declaration is a *hint*: `runTool` re-parses every argument against the full Zod schema
  before a row is read. There is a test asserting that boundary still holds.
- `responseMimeType: 'application/json'` on non-tool calls, so fewer fenced replies for
  `parseModelJson` to unwrap.

### Two guards added

- **Env names the key the selected provider needs**, rather than "a key is missing" for a
  two-key schema.
- **Provider/model mismatch fails at boot.** `.env.example` ships Claude names, so
  switching to Gemini and forgetting the models would otherwise 404 at the first
  generation — long after boot, and only for whoever opened an AI panel.

### A test that earned its keep

`no-auto-execution.test.ts` failed the moment the outbound `fetch` moved out of
`client.ts` — exactly what it exists to catch. Its allowlist now names both provider
adapters as the only permitted outbound callers.

### Verified live against a real Gemini key

Both paths run end to end. The brief: 14s, three drivers, every ref grounded, zero dropped.
The copilot on `dev_7f31`: real tool calls, ANSWERED, two grounded claims, zero dropped,
and it found the four linked accounts — the demo's centrepiece finding.

Getting there surfaced **five real defects**, four of them in code that predates Gemini:

1. **`responseMimeType: 'application/json'` is not portable.** `gemini-3.6-flash` accepts
   it; `gemini-3.1-flash-lite` returns **404 for the whole request**. It is no longer sent
   at all — the prompts already ask for bare JSON and `parseModelJson` unwraps a fenced
   reply. Sending it would make the choice of model name a minefield where a valid model
   fails every call for a reason the error never names.
2. **Node strip-only mode rejects parameter properties** (`constructor(readonly status)`).
   Broke every script path including `pnpm ai:warm`. Same trap the seed's `IdFactory` hit.
3. **`evidenceRefsSchema.max(12)` was an editorial limit wearing a validator's clothes.**
   A model that cited *thirteen real, verifiable records* had its whole grounded answer
   rejected after all the retrieval was done. Citing more is a better citation, not a
   defect. Now 40, and the renderer says "+N more" instead of silently showing six.
4. **The copilot could never state a count.** `packFromEvidence` built a pack with empty
   `computed.metrics`, so "12 payments" was rejected as invented even though the tool
   returned exactly 12 rows. `retrievalCounts()` now publishes what the tools returned —
   a figure the *server* computed, which is the same standard every other number meets.
5. **`inventedNumbers` read figures out of cited identifiers.** `cust_5d5641` yields
   "5641". Naming a record in prose is exactly what the product asks for, and this rejected
   it. Identifiers are stripped before the numeral scan; whether they resolve is
   `unresolvableRefs`' job.

3, 4 and 5 would all have bitten Anthropic too, the moment a model happened to cite
generously, count something, or name an id in a sentence. Claude just never did in the
fixtures. All five have regression tests.

### Gemini free tier: the quota shape that matters

Quota is **per model per day** (`GenerateRequestsPerDayPerProjectPerModel-FreeTier`), not
per minute — the `retryDelay: 40s` in the error body is misleading. Waiting does not help.

Hence `AI_MODEL_SYNTHESIS` and `AI_MODEL_COPILOT` are set to *different* models: it roughly
doubles what a demo can spend, and the copilot is the hungry one at 6–8 model calls per
question. Verified working: `gemini-3.6-flash` (synthesis), `gemini-3.1-flash-lite`
(copilot). A 429 whose `quotaId` contains `PerDay` means switch model, not wait.

Also: these are **thinking models** — 100–800 output tokens go on reasoning before the
answer starts, which is why `GEMINI_MAX_OUTPUT_TOKENS` is 4,000 against Anthropic's 1,500.
A budget sized for the answer alone truncates it, and that surfaces as a schema failure
pointing nowhere near the cause.

Gemini 3 also attaches a `thoughtSignature` to each tool call that must be replayed on the
next turn, carried through the loop as opaque `ToolCall.providerMetadata`.

The AI-on e2e tests **skip with the provider's own error text** when quota is exhausted,
rather than failing. A spent free tier is an environment condition, not a defect — but it
must not read as a pass either, so the run says plainly what went unverified and why.

## The handover copy ships a working .env

At the owner's explicit instruction (twice, after I raised the exposure once), the zip now
includes `.env` with a live Gemini free-tier key, so the recipient has nothing to configure.

The consequence that needed fixing: `docs/AGENT_SETUP.md` STEP 3 previously told the agent
to `Copy-Item .env.example .env`, which would have **silently wiped the key** — and the
failure would not have appeared until someone opened an AI panel. That step now verifies
the provided file and explicitly forbids overwriting it. The troubleshooting entries that
pointed back at "redo STEP 3" were updated too; they now say to report the missing variable
rather than reconstruct one.

`.env` is still in `.gitignore` — it is excluded from version control and included in the
handover archive only, which is a deliberate, one-off decision rather than a change of
policy. If this project is ever pushed to a remote, the key should be rotated first.

Verified: unzipping to a clean directory yields a complete `.env`, and `pnpm install`
through `pnpm typecheck` passes from it.

## 3D entity network (login + dashboard)

Added on request. `three` + `@types/three`, dynamically imported so first-load JS is
unchanged at 103 kB — `/login` 1.16 → 2.22 kB, `/overview` 1.48 → 2.62 kB.

- `src/components/three/risk-network.tsx` — the scene. Hover lifts and names a node, drag
  orbits, wheel zooms, click opens that entity's investigation. Idle rotation runs only
  when the pointer is away, and stops entirely under `prefers-reduced-motion` while hover,
  drag and click keep working.
- `src/server/queries/network.ts` — real data: stored `EntityLink` rows and risk bands.
  Colour is the computed band, size is the score, and the glowing cluster is the connected
  component with the highest combined risk.
- Login uses a **generated** network (`login-network.ts`) because sign-in happens before
  there is a session and nothing there may read customer data. Clicking does nothing there
  — offering a click that goes nowhere is worse than offering none.

**This contradicts `Design.md` §6 and §18**, which forbid 3D and non-state-communicating
motion in the console. That was raised before building and the owner chose to proceed. The
docs still say the old thing; if anyone reads them against the code, this is why.

### What went wrong while building it, worth not repeating

- **First dashboard render: 70 nodes, 3 links.** Taking the top links and then truncating
  the node list orphans nearly every edge. Nodes are now admitted *through* their links.
- **The fraud ring landed behind the login footer** because placement was by index. The
  focus cluster is now positioned deliberately — what the scene is *for* gets the good spot.
- `THREE.Clock` is deprecated in 0.185 and warns on every mount; replaced with a
  `performance.now()` delta.
- The canvas is `aria-hidden` and every entity in it is also in the tables around it. A
  click target reachable only by mouse must never be the only route somewhere.

## Two test bugs that looked like product bugs

- **`ai.spec.ts` hardcoded `/claude/`** for the model name. Switching the deployment to
  Gemini failed two tests while the product worked perfectly — the test was asserting my
  assumption rather than the contract. It now reads `AI_PROVIDER` from `.env` (same way
  `AI_ENABLED` is read) and matches the configured family.
- **A withheld generation failed the suite.** `AI_MALFORMED` / `AI_UNGROUNDED` mean the
  model produced something unverifiable and the product refused to render it — the
  guarantee working. `skipIfNothingToAssert` now skips on those as well as on quota, so a
  correct refusal cannot be scored as a regression. A persistent problem still shows up, as
  every run skipping.

## Sign-in failures are almost always the database

`/api/health` returning 503 means Postgres is down, not that the credentials are wrong.
Docker stopping is the usual cause. This is now the first entry in both troubleshooting
tables, because "credentials don't work" sends people to the password every time.

## If you pick this up next

Nothing in `Phases.md` is outstanding. The honest next steps are the ones `PRD.md` §16
lists as near-term, plus the scale limit noted above.
