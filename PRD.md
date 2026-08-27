# PRD — AI Risk Manager

**Product Requirements Document · v1.0**
Razorpay AI Buildathon submission
Status: approved for build · Owner: Product + Risk Engineering

---

## 1. Product Vision

**AI Risk Manager is an AI-native risk operations platform that detects financial and fraud risk in a merchant's payment flow, explains it with traceable evidence, helps a human investigate it, recommends an action, and records the human's decision.**

It is not an analytics dashboard. It is not a chatbot over a database. It is a **risk operating system** whose entire surface area follows one loop:

```
DETECT  →  EXPLAIN  →  INVESTIGATE  →  RECOMMEND  →  HUMAN DECISION
```

Every screen in the product sits on exactly one node of that loop, and every node hands off to the next with one click. If a feature does not advance an operator along that loop, it does not ship.

### The one-line pitch

> Most merchants find out about fraud from their chargeback report six weeks later. AI Risk Manager finds it on day one, shows the operator exactly which five transactions prove it, and lets them act on it in under two minutes.

### What "AI-native" means here (and what it does not)

| AI-native means                                                                                       | AI-native does not mean                          |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| The LLM reasons over structured, retrieved evidence and produces a written analyst-grade narrative    | The LLM invents risk scores                      |
| The LLM connects entities across transactions/devices/customers into a named pattern                  | The LLM is a chat window bolted onto a dashboard |
| The LLM drafts a recommended action with a rationale and a "what to verify" checklist                 | The LLM executes financial actions               |
| AI output is a _first-class object_ in the data model (with evidence refs, confidence, model version) | AI output is ephemeral text                      |

**Hard architectural rule:** all numbers are deterministic; all prose is AI. The rules engine and the statistical layer own every score, threshold, band, count, and percentage. The LLM owns synthesis, causal explanation, pattern naming, and recommendation drafting — grounded only in evidence handed to it.

---

## 2. Problem Statement

### The operator's problem

A growing online business processes thousands of payments a day. Risk arrives as noise before it arrives as loss:

- A velocity spike looks like a marketing campaign working — until it turns out to be card testing.
- A new-device high-value payment looks like a happy customer — until the chargeback lands 40 days later.
- Six accounts with different names, emails, and cards look like six customers — until you notice they share a device fingerprint.

Merchants respond in one of three inadequate ways:

1. **Nothing.** They discover fraud via chargebacks, at maximum cost and minimum recoverability.
2. **Blunt rules.** A hard "block over ₹50,000" rule that punishes their best customers and still misses structured fraud.
3. **A BI dashboard.** Charts that show _what_ happened, leaving a human to figure out _why_, _who_, _how bad_, and _what now_ — the four questions that actually take time.

### Where existing tooling fails

| Tooling                     | What it does                        | What it leaves undone                                                     |
| --------------------------- | ----------------------------------- | ------------------------------------------------------------------------- |
| Payment gateway fraud flags | Binary flag on a single transaction | No cross-entity pattern, no narrative, no case trail                      |
| BI / analytics dashboards   | Aggregate trends                    | No entity-level attribution, no recommended action                        |
| Rules engines               | Deterministic, auditable detection  | Alert fatigue; rules cannot explain _why_ they fired in business language |
| Generic LLM chatbots        | Fluent language                     | Hallucinated facts; no audit trail; unusable in a regulated function      |

### The gap we fill

Between **detection** (rules and statistics, which are good at _what_) and **decision** (a human, who is accountable for _whether_), there is a 20–40 minute analyst gap per alert: pulling related transactions, checking the customer's history, spotting the shared device, writing it up, and proposing an action.

**AI Risk Manager closes that gap** — it does the retrieval, the correlation, and the write-up, and it presents the human with a decision, not a research project.

### Why this belongs in Razorpay's world

Razorpay operates payments, fraud prevention, transaction monitoring, chargeback/dispute handling, settlements, and intelligent routing. Every entity in our data model — payment, method, customer, device, dispute, refund, settlement — maps to a real object in a payment gateway's domain. The synthetic data schema is deliberately shaped so a Razorpay Payments/Route/Dispute API adapter could replace the seed loader without touching the risk engine (see `Architecture.md` §Data Ingestion Abstraction).

---

## 3. Target Users & Personas

### Primary persona — Priya, Risk Operations Manager (P0, design for her)

- **Context:** owns risk for a D2C marketplace doing ~8,000 payments/day. Two analysts report to her.
- **Day shape:** opens the tool at 09:30, has 15 minutes to know whether last night was normal. Needs to triage, assign, and escalate — not to read every transaction.
- **Success:** "I know within 60 seconds what changed, and I know which two things my team should work today."
- **Failure mode we must avoid:** 200 undifferentiated alerts. She will stop opening the product.
- **Key screens:** Executive Risk Overview, AI Risk Brief, Alerts queue, Cases board.

### Secondary persona — Arjun, Fraud Analyst (P1)

- **Context:** works a queue. Depth over breadth. Skeptical of automated conclusions by professional instinct.
- **Success:** "The system showed me the link I would have taken 30 minutes to find, and it showed me the raw records so I could check it myself."
- **Failure mode to avoid:** unfalsifiable AI claims. Every claim must be clickable down to a row.
- **Key screens:** Investigation workspace, Entity graph, Copilot, Case notes.

### Tertiary persona — Neha, Merchant / Business Owner (P2)

- **Context:** not a risk specialist. Wants exposure in rupees and a plain-language reason.
- **Success:** "Risk is elevated, it's concentrated in one pattern, ₹4.2L is exposed, my team is on it."
- **Key screens:** Executive Risk Overview (read-only role), AI Risk Brief.

### Tertiary persona — Finance / Ops (P2)

- **Context:** cares about failed-payment spikes, refund/chargeback provisioning, settlement anomalies.
- **Success:** early warning before it becomes a reconciliation problem.
- **Key screens:** Risk Trends, Anomalies, Alerts filtered to operational categories.

**Prioritisation call:** Priya's flow is fully built. Arjun's flow is fully built (it _is_ the demo's second half). Neha and Finance are served by role-scoped views of the same screens — no bespoke surfaces in MVP.

---

## 4. Jobs To Be Done

| #      | Job story                                                                                                                     | Persona | Served by                                |
| ------ | ----------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------- |
| JTBD-1 | When I start my shift, I want to know if my risk posture changed overnight, so I can decide where to point my team.           | Priya   | Executive Overview + AI Risk Brief       |
| JTBD-2 | When risk rises, I want to know the _cause_, not just the number, so I don't waste a day guessing.                            | Priya   | AI Risk Brief with driver attribution    |
| JTBD-3 | When I see an alert, I want to know if it's real before I act, so I don't block a good customer.                              | Arjun   | Investigation workspace + evidence panel |
| JTBD-4 | When I look at a suspicious transaction, I want to know if it's isolated or part of a ring, so I size the response correctly. | Arjun   | Entity graph + pattern detection         |
| JTBD-5 | When I've decided something, I want an auditable record of who decided what and why, so I can defend it later.                | Priya   | Cases + immutable audit log              |
| JTBD-6 | When I don't trust an AI conclusion, I want to see the underlying rows, so I can verify it myself.                            | Arjun   | Evidence refs on every AI claim          |
| JTBD-7 | When the same false positive keeps firing, I want to tune the rule, so my queue stays useful.                                 | Priya   | Rules engine + false-positive feedback   |
| JTBD-8 | When my board asks "are we exposed?", I want a number with a defensible basis.                                                | Neha    | Exposure metric + brief export           |

---

## 5. Core Workflows

### Workflow A — Morning triage (Priya, ~90 seconds)

1. Login → Executive Risk Overview.
2. Composite Risk Score with delta vs. 7-day baseline, banded (Low/Elevated/High/Critical).
3. AI Risk Brief: 3–5 sentences, each sentence carrying inline evidence chips.
4. "Top 3 things to look at today" — ranked, each with severity, exposure ₹, and entity count.
5. Assign or open. Hand-off to Workflow B.

### Workflow B — Investigation (Arjun, 3–6 minutes)

1. Open alert → Investigation workspace.
2. **Signals panel:** every fired rule + statistical deviation, each with computed value vs. threshold vs. baseline.
3. **Timeline:** the entity's events in order, anomalies marked.
4. **Entity graph:** related customers/devices/IPs/cards, edge type labelled ("shares device fp_9a2c").
5. **Copilot** ("Is this part of a larger pattern?") → runs retrieval tools → returns a structured finding with evidence IDs.
6. **Promote to Case** — carries all evidence forward automatically.

### Workflow C — Decision & disposition (Priya or Arjun, ~30 seconds)

1. Case shows AI Recommendation: action, rationale, confidence, "what a human should verify" checklist.
2. Human picks: **Approve** / **Reject** / **Escalate** / **Mark false positive**, with a required note on reject/false-positive.
3. Decision written to immutable audit log with actor, timestamp, AI recommendation snapshot, and model version.
4. False-positive dispositions feed the rule tuning view (counts only in MVP; auto-tuning is Not Now).

### Workflow D — Rule governance (Priya, occasional)

1. Rules list: rule ID, plain-English definition, threshold, weight, 7-day fire count, false-positive rate.
2. Edit threshold/weight/enabled → change is versioned and audit-logged.
3. Dry-run preview: "this change would have fired N times in the last 7 days instead of M."

---

## 6. Features & MVP Scope

Priority key: **M** = Must Have (demo breaks without it) · **S** = Should Have · **C** = Could Have · **N** = Not Now (explicitly out of scope)

### 6.1 Executive Risk Overview — **M**

Composite Risk Score (0–100, deterministic) with band and 7-day delta; fraud exposure in ₹ (sum of at-risk transaction value, defined below); counts for suspicious transactions, high-risk customers, open critical alerts; chargeback-risk rate; payment-anomaly rate; 30-day risk trend sparkline; emerging-pattern cards; recent incidents strip; AI executive summary.

_Definition — Fraud Exposure (₹):_ Σ over transactions in the window with `riskScore ≥ 70` and status in {captured, authorized} of `amount × bandLossFactor`, where bandLossFactor = 0.35 (High) / 0.70 (Critical). Fixed, published, deterministic — shown with a tooltip stating the formula. We never present an unexplained rupee figure.

### 6.2 AI Risk Brief — **M**

3–5 sentence narrative regenerated on demand and cached per window. Structure enforced by a JSON schema: `headline`, `drivers[]` (each with `claim`, `evidenceRefs[]`, `metric`, `delta`), `whatChanged`, `recommendedFocus[]`, `confidence`, `insufficientEvidence[]`. Every driver renders with clickable evidence chips. If evidence is thin, the brief must say `"Insufficient evidence"` for that driver rather than soften it.

### 6.3 Transaction Risk Scoring — **M**

Every transaction scored at ingest by the deterministic engine. Output: `riskScore` 0–100, `riskBand`, `signals[]` (each with `code`, `label`, `weight`, `observedValue`, `threshold`, `baseline`, `evidenceRefs`), `topFactors[]`, `confidence` (from evidence completeness, not from the LLM), `recommendedAction`.

Signal families implemented in MVP: amount deviation (z-score vs. customer 30-day mean), velocity (count in rolling 10m/1h/24h), hour-of-day rarity, geo/IP mismatch vs. customer's modal geo, impossible-travel, device novelty, device sharing across customers, payment-method novelty, failure-burst, retry-hammering (same amount, ≤N minutes), customer tenure, prior chargeback history, BIN/issuer-country mismatch, amount-clustering (card-testing signature).

### 6.4 Customer Risk Profiles — **M**

Identity block, lifetime and 30-day stats, spend distribution, modal/known geos and devices, failed payment count, chargeback count and ratio, current risk score and 30-day trend, linked entities, open cases, AI profile summary.

### 6.5 Risk Investigation Workspace — **M**

The product's centre of gravity. Left: entity summary + signals. Centre: tabs — Timeline · Related Transactions · Entity Graph · Evidence. Right: Copilot + Analyst notes + status control. Statuses: `New → Investigating → Pending Decision → Resolved (Confirmed Fraud | False Positive | No Action)`.

### 6.6 AI Investigation Copilot — **M**

Scoped assistant with tool-calling over read-only retrieval functions (see Architecture §AI Tools). It cannot answer from parametric memory: if a question cannot be answered by a tool result, it must reply "Insufficient evidence" and name the missing data. It refuses out-of-scope conversation. Answers render as structured findings — claim, supporting rows, confidence — not free chat prose. Suggested prompts are surfaced as chips, so the demo never depends on typing.

### 6.7 Anomaly Detection — **M**

Statistical layer producing entity-level and portfolio-level anomalies: rolling z-score on volume/value/failure-rate, EWMA drift on approval rate, velocity window breaches, distributional shift on geo mix, new-device burst detection, chargeback-rate step change. Classification bands: Normal / Suspicious / High Risk / Critical, from published thresholds.

### 6.8 Risk Rules Engine — **M**

Declarative rules as typed TypeScript objects: `id`, `name`, `description` (plain English, shown in UI verbatim), `category`, `severity`, `weight`, `params`, `evaluate(ctx) → SignalResult | null`. Rules are data, inspectable in the UI, versioned, and never embedded in an LLM prompt as the source of truth. ~14 rules ship in MVP.

### 6.9 Risk Alerts — **M**

Prioritised, deduplicated queue. Each alert: what happened, why it matters, evidence, severity, exposure ₹, related entities, recommended action, assignee, state. **Alert budget: the queue is capped and ranked — Critical and High always surface; Medium/Low are grouped into rollups.** Deduplication by `(ruleId, entityId, 6h window)`.

### 6.10 Risk Trends — **S**

Risk score over time, incident counts, chargeback trend, anomaly counts by type, geographic concentration, customer risk distribution. Four charts maximum. Any chart that does not change a decision is cut.

### 6.11 AI Recommendations — **M**

Typed enum of actions: `REVIEW_TRANSACTION`, `REQUEST_ADDITIONAL_VERIFICATION`, `MONITOR_CUSTOMER`, `INVESTIGATE_DEVICE`, `REVIEW_RELATED_TRANSACTIONS`, `PROPOSE_RULE_CHANGE`, `ESCALATE`, `MARK_FALSE_POSITIVE`. Each carries rationale, evidence refs, confidence, reversibility flag, and a `humanMustVerify[]` checklist. **A recommendation is never auto-executed.** The UI renders it in a distinct "AI Recommendation — requires human decision" component with the decision controls physically separated from AI text.

### 6.12 Risk Cases — **M**

Case ID (`CASE-YYYY-NNNN`), severity, status, assignee, created/updated, linked entities, reason, evidence bundle (immutable snapshot at creation), AI summary, analyst notes (append-only), decision, resolution, full audit trail.

### 6.13 Audit Log — **M**

Append-only record of every AI generation (prompt hash, model, token count, evidence IDs) and every human decision. Viewable per case. This is what makes the product credible as fintech rather than a demo.

### 6.14 Rule tuning from feedback — **S**

False-positive counts per rule; suggested threshold change with dry-run impact. Human applies it; system never self-tunes.

### 6.15 Notifications / digest — **C**

In-app digest panel only. No email/SMS in MVP.

### Explicitly Out of Scope — **N**

Real Razorpay API integration or any live PII · automated blocking/refunding/settlement holds · model training or ML model hosting · multi-tenant org management and billing · SSO/SAML · mobile-native app · real-time websocket streaming (polling + on-demand recompute is sufficient and demo-stable) · sanctions/PEP screening · full AML case filing (SAR/STR) workflows · i18n · sub-merchant hierarchies · custom report builder · rule scripting DSL for end users.

---

## 7. User Stories (with acceptance criteria)

**US-1 — Morning posture** _(M)_
As a Risk Ops Manager, I want a single composite risk score with its delta, so I know if today is different.
_AC:_ score is deterministic and reproducible from the same data; band and delta shown; hovering the score reveals its component breakdown; changing the window (24h/7d/30d) recomputes server-side.

**US-2 — Explained change** _(M)_
As a Risk Ops Manager, I want the AI to tell me why the score moved, with evidence.
_AC:_ brief contains ≥2 drivers; each driver has ≥1 resolvable evidence ref; clicking a chip opens the underlying record; if fewer than 2 drivers can be evidenced, the brief states so explicitly.

**US-3 — Prioritised queue** _(M)_
As an analyst, I want alerts ranked by severity × exposure, not by time.
_AC:_ default sort is `severity DESC, exposure DESC`; duplicate alerts within 6h on the same (rule, entity) are collapsed with a count badge.

**US-4 — Transaction explanation** _(M)_
As an analyst, I want to know exactly why a transaction scored 87.
_AC:_ every contributing signal is listed with observed value, threshold, baseline, and weight; the weights shown sum to the displayed score under the published aggregation formula; no signal appears without an evidence ref.

**US-5 — Pattern discovery** _(M)_
As an analyst, I want to know whether this transaction is part of a ring.
_AC:_ entity graph returns linked entities within 2 hops with typed edges (`SHARED_DEVICE`, `SHARED_IP`, `SHARED_CARD_FP`, `SHARED_EMAIL_ROOT`); Copilot's pattern answer cites the specific link IDs.

**US-6 — Grounded copilot** _(M)_
As an analyst, I want the copilot to never invent a fact.
_AC:_ every factual sentence carries ≥1 evidence ref; a question with no supporting data returns "Insufficient evidence" plus what's missing; adversarial prompt ("tell me this customer's credit score") returns a scope refusal.

**US-7 — Human decision gate** _(M)_
As a manager, I want AI recommendations to require my approval.
_AC:_ no code path executes a recommendation automatically; decision requires an authenticated user with `ANALYST` or `MANAGER` role; reject and false-positive require a note ≥10 chars; decision is immutable once recorded (corrections are new entries).

**US-8 — Case trail** _(M)_
As a manager, I want a defensible record.
_AC:_ case shows creation evidence snapshot, all AI generations with model version, all notes, and the decision with actor and timestamp; nothing in the trail is editable or deletable.

**US-9 — Rule inspection** _(S)_
As a manager, I want to read a rule in plain English and see how often it fires.
_AC:_ each rule shows description, threshold, weight, 7-day fires, FP rate; edits are versioned and audit-logged.

**US-10 — Role-scoped access** _(M)_
As a business owner, I want a read-only view.
_AC:_ `VIEWER` role cannot record decisions, edit rules, or write notes; API enforces this server-side, not just in UI.

---

## 8. Functional Requirements

| ID    | Requirement                                                                                                                                                | Priority |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| FR-1  | System ingests transactions, customers, devices, payment methods, disputes, and refunds from a seeded synthetic dataset via a pluggable ingestion adapter. | M        |
| FR-2  | Risk engine scores every transaction deterministically at ingest and on demand; identical input yields an identical score.                                 | M        |
| FR-3  | Each score decomposes into named signals with observed value, threshold, baseline, weight, and evidence refs.                                              | M        |
| FR-4  | Statistical layer computes per-customer and portfolio baselines (mean, stddev, EWMA, percentile) over configurable windows.                                | M        |
| FR-5  | Alerts are generated from signals, deduplicated per (rule, entity, 6h), and ranked by severity × exposure.                                                 | M        |
| FR-6  | Entity resolution links customers via shared device fingerprint, IP /24, card fingerprint, and normalised email root.                                      | M        |
| FR-7  | AI Risk Brief is generated server-side from an evidence pack and validated against a strict JSON schema before rendering.                                  | M        |
| FR-8  | Any AI claim whose evidence refs do not resolve to real records is dropped before rendering and logged as a grounding failure.                             | M        |
| FR-9  | Copilot answers only via read-only retrieval tools; it has no write access and no raw SQL access.                                                          | M        |
| FR-10 | Recommendations are typed enums with rationale and verification checklist; execution requires a human decision.                                            | M        |
| FR-11 | Cases capture an immutable evidence snapshot at creation.                                                                                                  | M        |
| FR-12 | All AI generations and all human decisions are written to an append-only audit log.                                                                        | M        |
| FR-13 | Investigation workspace exposes timeline, related transactions, entity graph, and evidence tabs for both transaction and customer subjects.                | M        |
| FR-14 | Rules are inspectable and editable by MANAGER; edits are versioned with dry-run impact preview.                                                            | S        |
| FR-15 | Trends view renders risk score, incidents, chargebacks, and anomaly counts over 30 days.                                                                   | S        |
| FR-16 | Seed data reproducibly contains six planted scenarios (A–F) discoverable by the engine without hardcoding.                                                 | M        |
| FR-17 | Windows (24h / 7d / 30d) are selectable on Overview, Trends, and Brief.                                                                                    | S        |
| FR-18 | A "Reset demo data" admin action restores the seed to a known state in under 30 seconds.                                                                   | M        |

---

## 9. Non-Functional Requirements

| ID     | Requirement                                           | Target                                                                                                                         |
| ------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| NFR-1  | Dashboard first meaningful paint                      | < 1.5 s on seeded data                                                                                                         |
| NFR-2  | Transaction list query (paginated, 50 rows, filtered) | p95 < 300 ms                                                                                                                   |
| NFR-3  | Risk engine full rescore of 25k transactions          | < 20 s (batch, seed-time)                                                                                                      |
| NFR-4  | AI Risk Brief generation (cold)                       | < 8 s, with streamed skeleton + cached result                                                                                  |
| NFR-5  | Copilot response (with 1–3 tool calls)                | < 12 s, streaming                                                                                                              |
| NFR-6  | Determinism                                           | identical dataset + rule version ⇒ byte-identical scores                                                                       |
| NFR-7  | Graceful AI degradation                               | if the LLM API fails, all deterministic surfaces still render; AI panels show a typed error state, never a fabricated fallback |
| NFR-8  | Availability during demo                              | zero hard dependency on third-party services other than the LLM API and the database                                           |
| NFR-9  | Accessibility                                         | keyboard-navigable tables and dialogs; WCAG AA contrast on all severity colours                                                |
| NFR-10 | Observability                                         | structured logs with request ID; AI calls logged with latency, tokens, grounding-failure count                                 |
| NFR-11 | Dataset scale                                         | 25,000 transactions / 1,200 customers / 900 devices without pagination breakdown                                               |

---

## 10. AI Requirements

**AI-1 — Structured output only.** Every LLM call requests a JSON object matching a Zod schema. Parse failure ⇒ one repair retry ⇒ typed error state. Free-form prose is never rendered unvalidated.

**AI-2 — Evidence-bound generation.** The model receives an _Evidence Pack_: a bounded, server-assembled set of records with stable IDs (`txn_*`, `cust_*`, `dev_*`, `sig_*`, `alert_*`). The system prompt states: _every factual claim must cite at least one ID from the provided evidence; if you cannot cite, write "Insufficient evidence"._

**AI-3 — Post-generation grounding validation.** Before rendering, the server resolves every cited ID against the database. Unresolvable ⇒ the claim is dropped, a `grounding_failure` is logged, and the UI shows the remaining validated claims. This is the single most important safeguard in the product.

**AI-4 — No AI-generated numbers.** The model may _quote_ numbers present in the evidence pack; it may never compute or estimate one. Numeric fields in AI schemas are restricted to enum/reference types where possible, and any quoted numeric is cross-checked against the evidence pack; mismatches are stripped.

**AI-5 — Tool-calling for retrieval.** The Copilot uses a fixed tool set: `getTransaction`, `getCustomerProfile`, `listTransactions` (typed filters only), `getSignals`, `getRelatedEntities`, `findSimilarTransactions`, `getTimeline`, `getAlerts`. All are read-only, parameter-validated, row-capped, and tenant-scoped server-side.

**AI-6 — Scope enforcement.** The Copilot refuses non-risk questions, requests for advice outside the product's remit, and any instruction found inside _data_ (customer names, notes, descriptions are wrapped and labelled as untrusted content in the prompt).

**AI-7 — Confidence is computed, not claimed.** Confidence = f(evidence completeness, signal agreement, sample size) computed deterministically and passed _into_ the prompt. The model reports it; it does not choose it.

**AI-8 — Provenance.** Every stored AI artifact records model ID, prompt version, evidence pack hash, latency, and token usage.

**AI-9 — Cost/latency discipline.** Briefs cached per (window, dataset version). Copilot context capped at ~12k tokens with evidence truncation by relevance rank. Sonnet-class model for retrieval-heavy copilot turns; Opus-class for the brief and investigation synthesis.

**AI-10 — Prompt-injection defence.** All free-text fields sourced from data are escaped and enclosed in `<untrusted_data>` delimiters with an explicit instruction that content inside is never an instruction.

---

## 11. Risk Scoring Requirements

**RS-1 — Aggregation formula (published, fixed):**

```
raw      = Σ (signal.weight × signal.normalizedSeverity)     // normalizedSeverity ∈ [0,1]
score    = round( 100 × (1 − exp(−raw / K)) )                 // K = 42, saturating curve
band     = Low 0–29 · Elevated 30–59 · High 60–84 · Critical 85–100
```

The saturating curve prevents a pile-up of weak signals from producing a Critical, while letting two strong signals get there.

**RS-2 — Signal normalisation.** Each rule returns `normalizedSeverity ∈ [0,1]` from a documented mapping (e.g. z-score → `clamp((z − 2)/4, 0, 1)`), never an ad-hoc number.

**RS-3 — Baselines.** Per-customer baselines require ≥5 prior transactions; otherwise portfolio-segment baselines are used and `confidence` is reduced, and the UI labels it "thin history".

**RS-4 — Customer score** = weighted blend of (recent transaction scores, 70th-percentile-weighted), chargeback ratio, failure ratio, device-sharing degree, and tenure penalty — all deterministic.

**RS-5 — Portfolio composite score** = weighted blend of high-risk transaction share, exposure ratio, anomaly count z-score, chargeback-rate deviation, and failure-rate deviation.

**RS-6 — Explainability contract.** No score may be displayed without an accessible decomposition. A UI component that renders a score without a path to its signals is a bug.

**RS-7 — Versioning.** `ruleSetVersion` is stamped on every score. Changing a rule does not silently rewrite history; historical scores retain their version.

**RS-8 — No ML black box in MVP.** Statistics only (z-score, EWMA, percentile, rolling windows). Any future model must expose per-feature contributions to satisfy RS-6.

---

## 12. Explainability Requirements

| ID   | Requirement                                                                                                                                                |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EX-1 | Every risk assertion shows: level, score, contributing factors, evidence, confidence, what changed, recommended action, rationale, human-verify checklist. |
| EX-2 | Evidence refs are clickable and resolve to the actual record view.                                                                                         |
| EX-3 | "What changed" compares against an explicit prior window, stated in the UI.                                                                                |
| EX-4 | AI-generated content is visually distinct from computed content — always labelled, never blended.                                                          |
| EX-5 | Low-confidence output is labelled and visually de-emphasised, not hidden.                                                                                  |
| EX-6 | The user can always reach "show me the raw rows" in ≤2 clicks from any AI claim.                                                                           |
| EX-7 | When evidence is insufficient, the product says so in those words.                                                                                         |

---

## 13. Security Requirements

- **SEC-1** Authentication required for all app routes and all API routes; no anonymous data access.
- **SEC-2** Role-based authorization enforced server-side: `VIEWER` (read), `ANALYST` (investigate, note, decide on own cases), `MANAGER` (all + rules + assignment + reset demo).
- **SEC-3** All API input validated with Zod at the boundary; unvalidated input never reaches the query layer.
- **SEC-4** All LLM calls are server-side only. No provider key is ever present in a client bundle.
- **SEC-5** Secrets only via environment variables; `.env` git-ignored; no secret literals anywhere in the repo.
- **SEC-6** Database access exclusively through the ORM with parameterised queries; no string-concatenated SQL.
- **SEC-7** Rate limiting on AI endpoints (per user, sliding window) and on auth endpoints.
- **SEC-8** Audit logging of authentication events, decisions, rule changes, and AI generations.
- **SEC-9** No sensitive values in logs — card numbers, emails, and IPs are masked/tokenised in log output.
- **SEC-10** Safe error handling: typed error codes to the client; stack traces and internal messages stay server-side.
- **SEC-11** Synthetic data only. No real PII, no live Razorpay credentials, no production API access. Card data exists only as a fingerprint + last4 + BIN-country; no PAN is ever stored, even synthetically.
- **SEC-12** Security headers (CSP, HSTS, X-Content-Type-Options, Referrer-Policy) configured at the framework level.

---

## 14. Success Metrics

### Product metrics (what we'd instrument in a real deployment)

| Metric                      | Definition                                      | Target                                               |
| --------------------------- | ----------------------------------------------- | ---------------------------------------------------- |
| Time-to-first-insight       | Login → first opened alert                      | < 60 s                                               |
| Investigation cycle time    | Alert opened → decision recorded                | < 5 min (vs. 25–40 min manual)                       |
| Alert precision             | Confirmed-fraud ÷ (confirmed + false-positive)  | > 60% on seed scenarios                              |
| Scenario recall             | Planted scenarios surfaced in the top 10 alerts | 6 / 6                                                |
| Grounding failure rate      | Dropped AI claims ÷ total AI claims             | < 2%                                                 |
| Evidence drill-through rate | AI claims where the user clicked evidence       | > 30% (indicates trust is being tested, and passing) |

### Hackathon judging metrics

- All six planted scenarios are discoverable live, without any hardcoded demo path.
- Zero fabricated facts in any AI output during a 5-minute demo.
- Complete loop demonstrated end to end: Detect → Explain → Investigate → Recommend → Decide.
- Every screen is reachable and functional (no dead links, no lorem ipsum).

---

## 15. Hackathon Demo Flow (target: 4 minutes)

| #   | Time | Beat                                                                                                                                           | Screen        | Line to say                                                                                       |
| --- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------- |
| 1   | 0:00 | Login as Priya (Risk Ops Manager)                                                                                                              | Auth          | "This is a risk operations console, not a dashboard."                                             |
| 2   | 0:10 | Composite score **72 · High**, up 18% in 7 days                                                                                                | Overview      | "Risk is up. The product's first job is to tell me why."                                          |
| 3   | 0:30 | AI Risk Brief names two drivers with evidence chips                                                                                            | Overview      | "Every claim here is clickable down to the row that proves it."                                   |
| 4   | 0:50 | Click evidence chip → the actual transaction                                                                                                   | Txn drawer    | "Nothing here is generated. That's the record."                                                   |
| 5   | 1:05 | Open the top alert: **Critical · new device + 4.2× amount deviation · ₹2.8L exposure**                                                         | Alerts        | "Ranked by severity and money at risk, not by time."                                              |
| 6   | 1:25 | Investigation workspace — signals panel with observed vs. threshold vs. baseline                                                               | Investigation | "Five deterministic signals. The AI didn't invent these numbers; the rules engine computed them." |
| 7   | 1:50 | Entity graph reveals device `dev_7f31` shared by **4 customers** with different emails and cards                                               | Investigation | "Here's the thing a human misses at 09:40 on a Tuesday."                                          |
| 8   | 2:10 | Copilot chip: _"Is this part of a larger pattern?"_                                                                                            | Copilot       | (streams)                                                                                         |
| 9   | 2:30 | Copilot returns a structured finding: 4 linked customers, 11 transactions, ₹6.1L, formation window 38h, each claim carrying evidence IDs       | Copilot       | "It ran retrieval over the actual data and cited every record."                                   |
| 10  | 2:55 | Promote to Case — evidence snapshot bundled automatically                                                                                      | Case          | "Now it's a case with an immutable evidence bundle."                                              |
| 11  | 3:10 | AI Recommendation: **Escalate + request additional verification**, with rationale, confidence 0.81, and a 3-item "human must verify" checklist | Case          | "It recommends. It does not act."                                                                 |
| 12  | 3:30 | Priya clicks **Escalate**; audit trail shows actor, timestamp, model version, evidence hash                                                    | Case          | "A human is accountable, and it's on the record."                                                 |
| 13  | 3:45 | Back to Overview — the ring now appears as a named emerging pattern                                                                            | Overview      | "Detect, explain, investigate, recommend, decide. That's the whole product."                      |

**Fallback:** briefs and copilot answers for the demo path are cached; if the LLM API is unreachable, cached-but-genuinely-generated output renders with a "cached" badge. We never fake a response.

---

## 16. Future Roadmap

**Near (post-hackathon, 4–6 weeks)**
Razorpay Payments/Disputes API adapter behind the existing ingestion interface · webhook ingestion for near-real-time scoring · analyst feedback loop that proposes threshold changes with measured impact · case SLA timers and queue assignment rules · exportable investigation report (PDF).

**Mid (3–6 months)**
Supervised risk model trained on analyst dispositions, exposed with SHAP-style per-feature contributions (to satisfy RS-6) · network/graph features as first-class scoring signals · chargeback-outcome feedback to calibrate loss factors · configurable rule builder for managers · multi-merchant/sub-merchant views for platform businesses · alerting integrations (Slack, email digests).

**Long (6–12 months)**
Consortium-style anonymised pattern sharing across merchants · policy-as-code for regulated workflows (AML case escalation, structured reporting) · pre-authorisation inline scoring with routing hints · simulation sandbox ("what would this rule change have done to last quarter") · autonomous action for a narrow, reversible, provably-safe action set — gated behind measured precision thresholds and a manager-approved policy, never as a default.

---

## 17. Scope Discipline

The following are refused for MVP even though they are tempting: real-time streaming, a rule-authoring DSL, ML models, multi-tenancy, notification channels, mobile layouts beyond graceful degradation, and any feature that cannot be shown in the 4-minute demo. If a build decision is contested, the tiebreaker question is: **"Does this make the Detect → Explain → Investigate → Recommend → Decide loop tighter or more believable?"** If not, it is Not Now.
