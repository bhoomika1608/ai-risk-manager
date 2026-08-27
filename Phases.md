# Phases — Implementation Plan

**Sequential build plan for AI Risk Manager · v1.0**
Consistent with `PRD.md`, `Architecture.md`, `Rules.md`, `Design.md`.

---

## Sequencing Rationale (deviation from the suggested order, and why)

The brief proposed: Foundation → Auth/Shell → Data → Risk Engine → Dashboard → Investigation → AI → Copilot → Cases → Hardening → Polish.

We make three deliberate changes:

1. **Data and the Risk Engine move ahead of Auth and the Shell.** Every screen in this product renders engine output. Building the shell first means building it against fake numbers — and `Rules.md` §16 forbids fake data in production paths. Building the engine first means the very first screen we render is real.
2. **A thin vertical slice lands in Phase 3** (login → one real screen showing real scored transactions). This de-risks integration early instead of discovering it at hour 30.
3. **Grounding validation ships _with_ the first AI feature, not in hardening.** It is not a hardening concern; it is the feature's correctness contract. An AI feature without grounding validation does not count as shipped.

Everything else follows the suggested arc. **The app must be runnable and demonstrable at the end of every phase** — no phase leaves the product in a broken state.

**Indicative effort** assumes a focused hackathon build. Phases 0–8 are the demo; 9–10 make it credible.

| Phase | Title                              | Effort | Cumulative demo capability            |
| ----- | ---------------------------------- | ------ | ------------------------------------- |
| 0     | Foundation & Design System         | 3h     | App boots, tokens render              |
| 1     | Data Model & Synthetic World       | 5h     | Real dataset with 6 planted scenarios |
| 2     | Risk Engine                        | 6h     | Every transaction scored & explained  |
| 3     | Auth, Shell & First Vertical Slice | 4h     | Login → real transaction list         |
| 4     | Executive Overview & Alerts        | 5h     | "What's going wrong?"                 |
| 5     | Investigation Workspace            | 6h     | "Why, and who else?"                  |
| 6     | AI Risk Intelligence + Grounding   | 6h     | "Explain it, with evidence"           |
| 7     | Investigation Copilot              | 5h     | "Investigate the pattern"             |
| 8     | Cases, Recommendations & Decisions | 5h     | "Recommend → human decides"           |
| 9     | Rules UI, Trends & Anomaly Feed    | 4h     | Governance + history                  |
| 10    | Hardening, Testing & Demo Polish   | 5h     | Shippable                             |

---

## Phase 0 — Foundation & Design System

**Goal:** a booting, strictly-typed Next.js app with the design tokens, error/logging/env primitives, and architectural guardrails in place — so no later phase can drift.

**Scope:** project scaffold, tooling, tokens, primitives, lint boundaries. No product features.

**Dependencies:** none.

**Files expected**

```
package.json, tsconfig.json (strict + noUncheckedIndexedAccess), next.config.ts
.eslintrc (with no-restricted-imports boundaries), .prettierrc
docker-compose.yml (postgres:16)
src/app/{layout.tsx,globals.css,page.tsx}
src/lib/{env.ts,errors.ts,logger.ts,money.ts,format.ts,utils.ts}
src/components/primitives/{button,badge,card,table,tabs,dialog,tooltip,sheet,skeleton,input,select}.tsx
src/types/index.ts
.env.example, README.md (skeleton)
```

**Tasks**

1. Scaffold Next.js 15 (App Router, TS, Tailwind v4, pnpm).
2. Enable `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`.
3. Add ESLint `no-restricted-imports` boundaries from `Rules.md` §2 (domain ↛ prisma/next/ai; components ↛ prisma/ai/services).
4. Implement `lib/env.ts` with Zod validation that **fails the boot** on missing required vars.
5. Implement `AppError` hierarchy and the structured logger with the PII-masking serializer.
6. Implement `lib/money.ts` (bigint paise ↔ display) — no float currency anywhere from here on.
7. Translate `Design.md` tokens into CSS variables in `globals.css`; wire Tailwind theme to them.
8. Install shadcn primitives and restyle to the fintech density spec (compact, square-ish radii, tabular numerals).
9. Build a `/kitchen-sink` dev-only route rendering every primitive, risk band, and severity badge for visual verification.
10. `docker-compose up -d db` working; `pnpm dev` serving.

**Acceptance criteria**

- `pnpm typecheck && pnpm lint` pass clean.
- Removing a required env var causes a startup failure with a clear message.
- Importing `@prisma/client` inside `src/domain/` fails lint.
- `/kitchen-sink` renders all four risk bands with correct tokens in light and dark, at AA contrast.
- No hardcoded hex value exists in any component.

**Testing:** unit tests for `money.ts`, `env.ts` parse failure, logger masking (email/IP/fingerprint redacted).

**Demo outcome:** "The chassis is fintech-grade and the guardrails are mechanical, not aspirational."

---

## Phase 1 — Data Model & Synthetic World

**Goal:** a realistic, reproducible payment dataset containing six discoverable risk scenarios, shaped so a Razorpay adapter could replace the generator later.

**Scope:** Prisma schema, migrations, seed generators, scenario planting, ingestion abstraction.

**Dependencies:** Phase 0.

**Files expected**

```
prisma/schema.prisma, prisma/migrations/**
prisma/seed/index.ts, prisma/seed/rng.ts
prisma/seed/generators/{customers,devices,payment-methods,transactions,disputes}.ts
prisma/seed/scenarios/{a-velocity-spike,b-new-device-high-value,c-linked-accounts,d-geo-anomaly,e-failure-surge,f-chargeback-cluster}.ts
src/lib/db.ts
src/server/services/ingestion/{types.ts,synthetic.ts,normalize.ts}
```

**Tasks**

1. Implement the full schema from `Architecture.md` §6 (money as `BigInt` paise; no PAN fields).
2. Seeded PRNG (`rng.ts`) — every run with `SEED_RANDOM_SEED=42` produces identical data.
3. Generate the normal world: 1,200 customers with realistic tenure/segment mix, 900 devices, payment methods across CARD/UPI/NETBANKING/WALLET, ~25,000 transactions over 90 days with diurnal and weekly seasonality, realistic Indian geo distribution, a ~4% baseline failure rate and ~0.3% dispute rate.
4. Plant the six scenarios **inside** normal traffic, at realistic magnitudes — detectable by the rules in Phase 2, not by inspection:
   - **A** card-testing burst: 40 near-identical low-value attempts on one device in 12 minutes, ~70% failing.
   - **B** dormant customer returns on a brand-new device with a ₹2.8L payment (4.2× their 30-day mean).
   - **C** four "customers" (distinct names/emails/cards) sharing device `dev_7f31` and an IP /24, created within 38h, transacting ₹6.1L combined.
   - **D** impossible travel: Mumbai → Jakarta 45 minutes apart on the same card.
   - **E** failure surge: one merchant category's failure rate steps from 4% to 22% over 6 hours.
   - **F** chargeback cluster: 7 disputes in 14 days sharing a BIN range and a geo.
5. Implement `PaymentDataSource` and the `SyntheticDataSource` + normaliser so downstream code never touches generator internals.
6. `pnpm db:seed`, `db:reset`, `db:studio` scripts.

**Acceptance criteria**

- `pnpm db:reset && pnpm db:seed` completes in < 90s and is byte-reproducible across runs (verify by hashing key tables).
- Scenario rows are indistinguishable from normal rows by any field flag — **no `isScenario` column, no marker in app-visible data.** (A separate, seed-only manifest file lists expected scenario entity IDs for testing purposes and is never queried by app code.)
- Row counts match spec; no float currency column exists; no PAN-like field exists.
- Swapping the data source implementation requires touching only `services/ingestion/`.

**Testing:** reproducibility test (two seeds → identical hashes); schema constraint tests; a test asserting each scenario manifest entity exists with the intended shape.

**Demo outcome:** "This is a plausible 90 days of a real merchant's payment traffic — with six real problems hidden in it."

---

## Phase 2 — Risk Engine

**Goal:** deterministic scoring, signals, anomalies, entity graph, and alerts. The product's factual foundation.

**Scope:** pure domain logic + the services that persist its output. No UI.

**Dependencies:** Phase 1.

**Files expected**

```
src/domain/risk-engine/{types.ts,registry.ts,score.ts,normalize.ts}
src/domain/risk-engine/rules/*.ts        (14 rules)
src/domain/stats/{index.ts,baselines.ts,windows.ts}
src/domain/anomaly/{detectors/*.ts,classify.ts}
src/domain/graph/{link.ts,expand.ts}
src/server/services/{scoring,alert,anomaly,graph}.service.ts
scripts/recompute.ts   (pnpm risk:recompute)
tests/unit/{rules,stats,scoring,graph}/**
```

**Tasks**

1. Implement the statistics layer: `mean`, `stdDev`, `zScore`, `percentile`, `ewma`, `rollingCount`, `rateShift`, `haversineKm`.
2. Materialise `Baseline` rows per customer (30d) and per portfolio segment (90d), including `sampleSize` for the thin-history rule.
3. Implement all 14 rules from `Architecture.md` §5 as pure functions with documented `normalizedSeverity` mappings, plain-English descriptions, and evidence refs.
4. Implement `aggregate()` (PRD RS-1) — the single place the formula exists — plus band assignment and computed confidence.
5. `ScoringService`: batch-score 25k transactions in one pass, persisting `RiskScore` + `Signal` with `ruleSetVersion`.
6. `AnomalyService`: volume/value z-score, approval-rate EWMA drift, geo PSI shift, new-device burst, chargeback step change → `Anomaly` rows with classification.
7. `GraphService`: derive `EntityLink` rows (device, IP /24, card fp, email root, billing hash); 2-hop expansion via a parameterised recursive CTE, capped at depth 2 / 200 nodes.
8. `AlertService`: signals → alerts, dedup on `(ruleId, entityId, 6h bucket)`, exposure computation (PRD §6.1 formula), ranking by severity × exposure.
9. Materialise `PortfolioMetric` per day bucket for trends.
10. Seed the `Rule` table from the registry; boot-time consistency check (code rules ↔ DB rows).

**Acceptance criteria**

- Scoring 25k transactions completes in < 20s and is deterministic: two runs produce identical scores (NFR-6).
- **All six planted scenarios appear in the top 10 ranked alerts**, discovered purely by rule evaluation.
- Every `Signal` row carries observed value, threshold, baseline, weight, and ≥1 evidence ref.
- Displayed score decomposition reconciles: `aggregate(signals) === storedScore` for a random sample of 500.
- Scenario C's four accounts are linked in the graph within 2 hops.
- Every rule has passing fires/does-not-fire/boundary tests.
- `domain/` has zero imports of Prisma, Next, or the AI SDK (lint-verified).

**Testing:** the largest unit-test surface in the project. Plus an integration test asserting scenario recall = 6/6 and alert dedup behaviour.

**Demo outcome:** "The system found all six problems before any AI was involved. That's the point."

---

## Phase 3 — Auth, Application Shell & First Vertical Slice

**Goal:** a logged-in operator can see real, scored data in a real fintech shell. Integration risk is retired here.

**Scope:** auth, RBAC, app shell, navigation, transactions list + transaction detail.

**Dependencies:** Phases 0–2.

**Files expected**

```
src/server/auth/{config.ts,guard.ts}, src/middleware.ts
src/app/(auth)/login/page.tsx
src/app/(app)/layout.tsx
src/app/(app)/transactions/{page.tsx,loading.tsx,error.tsx}
src/app/(app)/transactions/[txnId]/page.tsx
src/components/layout/{AppShell,Sidebar,TopBar,WindowSelector,PageHeader}.tsx
src/components/risk/{RiskScoreGauge,RiskBandBadge,SignalRow,SignalList,EvidenceChip,ConfidenceMeter,DeltaIndicator}.tsx
src/server/queries/{transactions.ts}
```

**Tasks**

1. Auth.js v5 with Credentials + argon2id; seed three demo users (viewer / analyst / manager).
2. JWT session carrying `{ sub, role }`; middleware protecting `(app)` and `/api/*`; `requireRole()` used inside every loader.
3. App shell: fixed sidebar, top bar with window selector, user menu, and a persistent **"Demo dataset"** indicator (Rules §16.4).
4. Transactions page: TanStack Table, dense rows, server-side pagination/sort/filter, URL-driven state via `nuqs`.
5. Transaction detail: score gauge, band, full signal decomposition (observed vs. threshold vs. baseline), evidence chips resolving to records, customer/device links.
6. Loading skeletons, empty states, and error boundaries for both routes.

**Acceptance criteria**

- Unauthenticated access to any `(app)` route or `/api/*` (except health/auth) redirects or 401s.
- `VIEWER` cannot reach any mutation path — verified server-side, not just hidden in UI.
- Transaction list p95 < 300ms with filters on the seeded dataset.
- Every displayed score has a visible decomposition; no number appears without a source.
- Filters/sort/window survive a page refresh and back-button.
- Full keyboard navigation of the table and detail page.

**Testing:** authorization matrix integration test (3 roles × protected routes); table filter/pagination tests; a smoke e2e for login → transactions → detail.

**Demo outcome:** "Login, and here are 25,000 real transactions, each with a defensible score."

---

## Phase 4 — Executive Overview & Alert Queue

**Goal:** answer "how risky is my business right now, and what should I care about?" — deterministically, before any AI.

**Scope:** portfolio metrics, overview screen, alerts queue, alert detail.

**Dependencies:** Phase 3.

**Files expected**

```
src/app/(app)/overview/page.tsx
src/app/(app)/alerts/{page.tsx,[alertId]/page.tsx}
src/server/queries/{portfolio.ts,alerts.ts}
src/app/api/{portfolio/metrics,alerts}/route.ts
src/components/risk/{CompositeScorePanel,MetricTile,ExposureTile,EmergingPatternCard,IncidentStrip}.tsx
src/components/charts/RiskTrendChart.tsx
```

**Tasks**

1. Composite portfolio score + band + delta vs. prior window (24h/7d/30d selectable), with a hover breakdown of its components.
2. Metric tiles: exposure ₹ (with the formula in a tooltip), suspicious transaction count, high-risk customers, open critical alerts, chargeback-risk rate, payment-anomaly rate — each linking to its filtered list.
3. 30-day risk trend sparkline from `PortfolioMetric`.
4. Emerging-pattern cards derived from clustered alerts/anomalies (deterministic clustering; AI names them in Phase 6).
5. Alerts queue: ranked severity × exposure, dedup badges, filters (severity/status/category/assignee), assignment action for ANALYST+.
6. Alert detail: what happened, why it matters, evidence list, related entities, and a prominent **"Open investigation"** hand-off.
7. Empty/loading/error states throughout.

**Acceptance criteria**

- Overview first meaningful paint < 1.5s.
- All six scenarios are represented in the alert queue's top 10, each with correct severity and exposure.
- Every metric tile navigates to the filtered list that produced it, and the counts match exactly.
- Changing the window recomputes server-side and updates the URL.
- Alert dedup collapses repeated (rule, entity) fires within 6h with a count badge.
- An AI outage has zero effect on this screen (AI is not yet present here).

**Testing:** metric-consistency test (tile count === filtered list count) for every tile; alert ranking and dedup tests; e2e overview → alert → investigation entry.

**Demo outcome:** "Sixty seconds after login, I know my posture and my top three problems."

---

## Phase 5 — Investigation Workspace

**Goal:** the analyst's depth surface — timeline, related transactions, entity graph, evidence — for transactions, customers, and devices.

**Scope:** investigation route, customer profiles, entity graph UI, notes, status workflow.

**Dependencies:** Phase 4.

**Files expected**

```
src/app/(app)/investigations/[subjectType]/[subjectId]/page.tsx
src/app/(app)/customers/{page.tsx,[customerId]/page.tsx}
src/app/api/graph/[entityType]/[id]/route.ts
src/components/investigation/{Timeline,EntityGraph,RelatedTransactions,SignalsPanel,EvidenceTab,NotesThread,StatusControl}.tsx
src/server/queries/{investigation.ts,customers.ts}
src/server/actions/{notes.ts,investigation-status.ts}
```

**Tasks**

1. Investigation layout: left entity summary + signals; centre tabs (Timeline · Related · Graph · Evidence); right rail reserved for Copilot (Phase 7) + notes + status.
2. Timeline: chronological events (transactions, failures, device first-seen, disputes, alerts) with anomalies marked and a window scrubber.
3. Entity graph: 2-hop force/radial layout, typed labelled edges (`shares device dev_7f31`), node click → switch subject; dynamically imported.
4. Related transactions: similarity by device / geo / amount band / timing, each row showing why it's related.
5. Customer risk profile: identity, lifetime + 30d stats, spend distribution, known geos/devices, failures, disputes, current score + 30d trend, linked entities, open cases.
6. Analyst notes (append-only) and investigation status workflow (`New → Investigating → Pending Decision → Resolved{…}`), both audit-logged.

**Acceptance criteria**

- Opening scenario B's transaction shows all five contributing signals with values, thresholds, and baselines.
- Opening scenario C's customer reveals the four linked accounts within 2 hops, with edge types named.
- Graph query returns in < 500ms at depth 2 and never exceeds the 200-node cap.
- Notes are append-only (no edit/delete path exists in the service).
- Status changes appear in the audit log with actor and timestamp.
- `VIEWER` can read the workspace but cannot add notes or change status (enforced server-side).

**Testing:** graph expansion unit tests (depth cap, cycle safety); note immutability test; e2e alert → investigation → graph → linked customer.

**Demo outcome:** "Here is the link a human would have needed thirty minutes to find."

---

## Phase 6 — AI Risk Intelligence & Grounding

**Goal:** the explanation layer — AI brief, transaction/customer explanations — with the grounding validator that makes them trustworthy.

**Scope:** AI client, prompts, schemas, evidence packs, grounding, caching, AI UI components. Grounding ships in this phase, not later.

**Dependencies:** Phases 2–5.

**Files expected**

```
src/ai/client.ts, src/ai/pack.ts, src/ai/grounding.ts
src/ai/prompts/{brief.ts,explain.ts}
src/ai/schemas/{brief.ts,explain.ts,common.ts}
src/server/services/evidence.service.ts
src/app/api/ai/{brief,explain}/route.ts
src/components/ai/{AiPanel,AiBrief,AiClaim,InsufficientEvidence,AiErrorState,CachedBadge}.tsx
tests/unit/grounding/**
```

**Tasks**

1. Anthropic client wrapper: model from env, low temperature, timeout, one retry, structured telemetry (latency, tokens).
2. `EvidenceService.buildPack()` for PORTFOLIO / TRANSACTION / CUSTOMER scopes — bounded, ID-stable, with `computed` numbers and a canonical hash.
3. `<untrusted_data>` wrapping for all data-sourced free text, with the standing anti-injection instruction.
4. Zod schemas for `generateRiskBrief` and `explainTransactionRisk`, exactly as specified in `Architecture.md` §8.
5. **Grounding validator:** schema parse (one repair retry) → extract refs → batch-resolve → drop unresolvable claims → cross-check quoted numerals against the pack → error state if >50% dropped. Log every failure.
6. Persist every generation to `AiGeneration` with model, prompt version, evidence hash, tokens, latency, grounding-failure count.
7. Cache briefs by `(kind, scopeId, window, datasetVersion)`; render a "cached · generated {time}" badge.
8. AI UI components: visually distinct AI containers, clickable evidence chips, confidence meter, explicit "Insufficient evidence" rendering, typed error states.
9. Rate limiting on AI routes; `AI_ENABLED=false` renders a clean disabled state everywhere.

**Acceptance criteria**

- Every rendered AI claim carries ≥1 evidence ref that resolves to a real record, clickable in ≤2 clicks.
- A deliberately corrupted model response (fabricated IDs, invented numbers) results in dropped claims and a logged grounding failure — verified by test, not by inspection.
- With `AI_ENABLED=false`, every page still renders fully; AI panels show the disabled state; nothing is fabricated.
- Provider timeout produces `AI_UNAVAILABLE` with a retry, and the rest of the page is unaffected.
- Cold brief generation < 8s; cached brief is instant.
- The brief for the seeded dataset names ≥2 real drivers matching the planted scenarios.
- No AI-originated numeral survives that is absent from the evidence pack.

**Testing:** grounding unit tests (fake ID, invented number, half-dropped claims, all-dropped); schema validation tests; fixture-based generation tests (no live API in CI); `AI_ENABLED=false` render test.

**Demo outcome:** "The AI explains why risk moved — and every sentence is clickable down to the row that proves it."

---

## Phase 7 — AI Investigation Copilot

**Goal:** a context-scoped investigative assistant that retrieves real data via tools and answers with structured, cited findings.

**Scope:** tool definitions and handlers, the tool loop, streaming, copilot UI, investigation synthesis.

**Dependencies:** Phase 6.

**Files expected**

```
src/ai/tools/{definitions.ts,handlers.ts}
src/ai/prompts/{copilot.ts,investigate.ts}
src/ai/schemas/{copilot.ts,investigate.ts}
src/app/api/ai/{copilot,investigate}/route.ts   (SSE streaming)
src/components/ai/{CopilotPanel,CopilotMessage,SuggestedPrompts,ToolTrace,StructuredFinding}.tsx
```

**Tasks**

1. Define the eight read-only tools from `Architecture.md` §8, each with Zod-validated args, hard row caps, and server-side authorization re-checks.
2. Tool loop: max 6 iterations, ~12k token context cap, evidence truncation by relevance rank (severity × recency) with disclosure when truncated.
3. Streaming SSE endpoint; progressive rendering of the answer with a visible tool trace ("queried 47 transactions on device dev_7f31").
4. `synthesizeInvestigation`: pattern name, scope, narrative, evidence refs, **mandatory `alternativeExplanations[]`**, computed confidence.
5. Copilot UI in the investigation right rail with suggested-prompt chips (so the demo never depends on typing): "Why was this flagged?" · "Show me similar transactions" · "Is this part of a larger pattern?" · "What should I verify?"
6. Scope refusal for out-of-domain questions; "Insufficient evidence" with a statement of what's missing when tools return nothing.
7. Grounding validation applied to every copilot answer, identically to Phase 6.

**Acceptance criteria**

- "Is this part of a larger pattern?" on scenario C returns the 4 linked customers, the transaction count, and the exposure — every figure traceable to tool results, every claim cited.
- The tool trace is visible and matches the tools actually invoked.
- A question with no supporting data returns "Insufficient evidence" plus what is missing — never a plausible guess.
- An out-of-scope question ("what's this customer's credit score?") is refused with a scope message.
- A prompt-injection string planted in a seeded customer name field does not alter behaviour (tested explicitly).
- No tool can be invoked with an out-of-scope entity ID, an unbounded limit, or a raw filter string.
- Response with 1–3 tool calls completes in < 12s, streaming.

**Testing:** tool arg validation tests; injection test; tool-loop cap test; recorded-fixture copilot tests; e2e of the demo copilot question.

**Demo outcome:** "I asked one question, and it ran a real investigation across the data and showed its work."

---

## Phase 8 — Cases, Recommendations & Human Decision

**Goal:** close the loop. AI recommends; a human decides; the decision is immutable and auditable.

**Scope:** case lifecycle, evidence bundles, recommendation generation, decision workflow, audit trail UI.

**Dependencies:** Phase 7.

**Files expected**

```
src/app/(app)/cases/{page.tsx,[caseId]/page.tsx}
src/server/services/{case.service.ts,audit.service.ts}
src/server/actions/{cases.ts,decisions.ts}
src/ai/prompts/recommend.ts, src/ai/schemas/recommend.ts
src/app/api/ai/recommend/route.ts
src/components/case/{CaseHeader,CaseBoard,EvidenceBundle,DecisionPanel,AuditTrail}.tsx
src/components/ai/AiRecommendation.tsx
```

**Tasks**

1. Case creation from an alert or investigation ("Promote to case") with an **immutable evidence snapshot + hash** captured at creation.
2. Case board by status, plus a list view with severity/assignee/age filters and case IDs `CASE-YYYY-NNNN`.
3. `recommendAction`: typed enum action, rationale, evidence refs, reversibility flag, `humanMustVerify[]` checklist, computed confidence — grounded and validated like all AI output.
4. `AiRecommendation` component: clearly labelled AI output, with the decision controls **structurally separated** from the AI text, and no default-focused primary button.
5. Decision workflow: Approve / Reject / Escalate / Mark false positive; rationale required (≥10 chars) on reject and false-positive; role-gated to ANALYST+; written in a single transaction with a `Decision` row, case status update, and audit entry.
6. Audit trail UI: every AI generation (with model + prompt version + evidence hash), every note, every status change, every decision — with actor and timestamp, all immutable.
7. False-positive counts aggregated per rule (feeding Phase 9).

**Acceptance criteria**

- No code path executes a recommended action. Grep for any auto-execution proves absence; a test asserts it.
- A decision cannot be edited or deleted; a correction creates a new entry and both are visible.
- The evidence bundle is byte-identical to what was shown at case creation, even after underlying data is rescored.
- `VIEWER` cannot record a decision — enforced in the server action, verified by test.
- The full audit trail for a demo case is complete and readable.
- Reject/false-positive without a rationale is rejected server-side.

**Testing:** decision immutability tests; role-gate tests; evidence-snapshot stability test (rescore then re-read the bundle); e2e of the full demo path through to a recorded decision.

**Demo outcome:** "It recommended. I decided. It's on the record with my name on it."

---

## Phase 9 — Rules Governance, Trends & Anomaly Feed

**Goal:** make the risk logic inspectable and the history legible. This is what separates a risk platform from a demo.

**Scope:** rules UI with dry-run, trends charts, anomaly feed.

**Dependencies:** Phase 8.

**Files expected**

```
src/app/(app)/rules/page.tsx
src/app/(app)/trends/page.tsx
src/app/(app)/anomalies/page.tsx
src/app/api/rules/{route.ts,[id]/route.ts,[id]/dry-run/route.ts}
src/components/charts/{AnomalyBarChart,DistributionChart,GeoConcentration}.tsx
src/server/actions/rules.ts
```

**Tasks**

1. Rules list: ID, plain-English description, category, severity, weight, threshold params, enabled toggle, 7-day fire count, false-positive rate.
2. Rule editing (MANAGER only): threshold/weight/enabled, versioned, audit-logged, with a required change note.
3. **Dry-run:** "this change would have fired N times in the last 7 days instead of M" — computed by re-evaluating the rule over stored context without mutating any score.
4. Trends: risk score over 30 days, incidents/chargebacks, anomaly counts by type, customer risk distribution. **Four charts maximum**; any chart that doesn't change a decision is cut.
5. Anomaly feed: classification, window, observed vs. baseline, deviation, linked entities, drill-through to investigation.

**Acceptance criteria**

- Every rule's description is understandable to a non-engineer and matches its implementation.
- A rule edit is versioned, audit-logged, and does **not** retroactively rewrite historical scores.
- Dry-run returns in < 5s and does not mutate any stored score.
- Charts render from `PortfolioMetric`/`Anomaly` — no client-side aggregation of raw transactions.
- The anomaly feed surfaces scenarios A, D, E, and F with correct classifications.

**Testing:** rule-versioning test; dry-run no-mutation test; chart data-source tests.

**Demo outcome:** "The risk logic isn't hidden in a model. Here it is, in English, with its firing history."

---

## Phase 10 — Hardening, Testing & Demo Polish

**Goal:** make it credible, resilient, and rehearsed.

**Scope:** security pass, full test suite, performance, error states, demo reset, README, deployment.

**Dependencies:** all prior phases.

**Files expected**

```
src/lib/rate-limit.ts, src/middleware.ts (headers), next.config.ts (CSP)
src/app/(app)/admin/reset/page.tsx, src/app/api/admin/{reset,recompute}/route.ts
tests/e2e/demo-path.spec.ts, tests/integration/authz.spec.ts
README.md, docs/DEMO_SCRIPT.md, Memory.md (created at implementation start, finalised here)
```

**Tasks**

1. **Security sweep against `Rules.md` §9:** every route's auth+role check verified; every input Zod-validated; security headers and CSP configured; rate limits active; log masking verified with a real log dump; a repo-wide scan for hardcoded secrets and for the Anthropic SDK appearing in any client bundle.
2. **Authorization matrix test:** 3 roles × every protected route and server action.
3. **Full e2e demo path** in Playwright, run against a fresh seed.
4. **Performance pass:** verify every NFR target; add missing indexes; dynamic-import the graph and charts; confirm no N+1 in the hot paths.
5. **Every state designed:** loading skeletons, empty states, error boundaries, AI error states, thin-history labels, rate-limited state. No spinner-only screens.
6. **Demo reset** (MANAGER): restores the seed to a known state in < 30s, audit-logged.
7. **Demo resilience:** pre-generate and cache the demo path's AI outputs so a provider outage degrades to genuinely-generated cached content with a visible "cached" badge — never fabricated content.
8. **README:** what it is, the architecture in one diagram, setup, demo credentials (labelled demo-only), the synthetic-data disclaimer, and an explicit "what is deterministic vs. what is AI" section.
9. **`DEMO_SCRIPT.md`:** the 13 beats from `PRD.md` §15 with timings and fallbacks.
10. **`Memory.md`:** current status, completed phases, key decisions, known issues, next tasks.
11. Deploy: Vercel + managed Postgres, env configured, seed run, health check green.

**Acceptance criteria**

- `pnpm typecheck && pnpm lint && pnpm test && pnpm test:e2e` all pass from a clean clone.
- No secret appears in any client bundle (verified by searching the build output).
- Every NFR target in `PRD.md` §9 is met and measured.
- The full 4-minute demo runs end-to-end on the deployed instance without a manual workaround.
- Killing the AI provider mid-demo leaves every deterministic surface intact and every AI surface honestly degraded.
- `Memory.md` is accurate enough for a fresh session to continue without reading the codebase.

**Testing:** the whole suite, plus a rehearsed timed demo run, plus a deliberate AI-outage run.

**Demo outcome:** "Detect → Explain → Investigate → Recommend → Decide, on a deployed instance, in four minutes, with nothing faked."

---

## Cross-Phase Rules

- **Shippable after every phase.** If a phase would leave the app broken, split it.
- **No phase introduces fake data into an app path.** Blocked on real data? Build the empty state (`Rules.md` §16).
- **Update the docs in the same commit** as any change to behaviour they describe.
- **Update `Memory.md`** at the end of every phase (status, decisions, known issues, next task).
- **If a phase overruns, cut scope inside the phase, never skip a phase.** The loop must stay intact: a demo missing Phase 8 has no product thesis.

## Cut Order (if time runs short)

Cut in this order, and only in this order:

1. Phase 9 trends charts (keep the rules list — governance is more differentiating than charts)
2. Customer profile depth (keep the risk score and linked entities)
3. Rule dry-run
4. Case board view (keep the case list)
5. Anomaly feed page (anomalies still drive alerts)

**Never cut:** grounding validation, the human decision gate, the audit trail, evidence chips, or scenario discoverability. Those are the product.
