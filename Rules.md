# Rules — Engineering Constitution for AI Risk Manager

**Binding rules for any AI coding agent or human working in this repository · v1.0**

Read this file before writing any code. It governs `PRD.md`, `Architecture.md`, `Phases.md`, and `Design.md` at the implementation level. Where a rule below conflicts with your instinct, the rule wins. Where a rule conflicts with an explicit user instruction in the current session, the user wins — but say which rule you are breaking and why.

**MUST / MUST NOT** = non-negotiable, a violation is a bug.
**SHOULD** = strong default, deviate only with a comment explaining why.

---

## 0. The Prime Directives

1. **All numbers are deterministic. All prose is AI.** No score, count, percentage, threshold, or rupee figure may originate from an LLM. MUST.
2. **No AI claim ships without resolvable evidence.** If it cannot be cited, it is dropped. MUST.
3. **AI recommends; humans decide.** No code path may execute a recommendation automatically. MUST.
4. **The product must work with the AI turned off** — degraded, labelled, but never fabricated. MUST.
5. **Preserve the loop.** Every feature belongs to Detect → Explain → Investigate → Recommend → Decide. If it belongs to none, do not build it.

---

## 1. General Coding Rules

- Write code that reads like the surrounding code. Match existing naming, file layout, and comment density. MUST.
- No commented-out code, no `TODO` without an owner and a phase reference, no dead exports. MUST NOT.
- Comments explain _why_, not _what_. A comment restating the code is noise. SHOULD.
- Functions do one thing. If a function exceeds ~60 lines or needs a section comment, split it. SHOULD.
- No file over ~400 lines. Split by responsibility, not arbitrarily. SHOULD.
- Prefer explicit over clever. This is a risk system; readability is a safety property.
- Never reformat or restructure code you were not asked to change. MUST NOT.
- No `console.log` in committed code — use `lib/logger.ts`. MUST NOT.

---

## 2. Architecture Rules

### The dependency direction is one-way and enforced

```
app/  →  server/  →  services/  →  domain/  →  types/
                  ↘  lib/
```

- `src/domain/**` MUST NOT import: Prisma, `@prisma/client`, `next/*`, `@anthropic-ai/sdk`, React, or anything with I/O. It is pure functions over plain data.
- `src/components/**` MUST NOT import: Prisma, the Anthropic SDK, or anything from `src/ai/**` or `src/server/services/**`. Components receive DTOs as props.
- `src/ai/**` MUST import `'server-only'` at the top of every module.
- `src/app/**` MUST NOT import Prisma directly. Go through `server/queries` or `server/services`.
- Add these as ESLint `no-restricted-imports` rules in Phase 0. They are not honour-system rules.

### Where business logic lives

| Kind of logic                                                                  | Correct home                                        | Never in                        |
| ------------------------------------------------------------------------------ | --------------------------------------------------- | ------------------------------- |
| Risk rules, scoring maths, statistics, anomaly classification, graph expansion | `src/domain/**`                                     | components, API routes, prompts |
| Fetch → compute → persist orchestration                                        | `src/server/services/**`                            | components, `domain/`           |
| Auth checks, input validation, response shaping                                | `src/server/{queries,actions}` and `src/app/api/**` | `domain/`, components           |
| Presentation, formatting, layout                                               | `src/components/**`, `src/lib/format.ts`            | `domain/`, services             |
| Prompt construction, schema validation, grounding                              | `src/ai/**`                                         | anywhere else                   |

**A risk threshold hardcoded in a React component is a Prime-Directive violation, not a style issue.**

### Structural rules

- One responsibility per module; the file name states it.
- Cross-cutting concerns (logging, errors, env, rate limiting, money) live in `lib/` and are imported, never re-implemented.
- No circular imports. If you need one, your layering is wrong.
- No new top-level directory without updating `Architecture.md` §14 in the same commit. MUST.

---

## 3. TypeScript Rules

- `strict: true`, plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`. MUST.
- `any` is forbidden. Use `unknown` + a type guard, or fix the type. MUST NOT.
- `as` casts are forbidden except: (a) after a Zod parse, (b) `as const`. Every other cast needs a comment justifying it. MUST.
- `@ts-ignore` / `@ts-expect-error` require a comment with a reason and a link/issue. SHOULD NOT appear at all.
- Non-null assertion `!` is forbidden outside tests. Handle the null. MUST NOT.
- Discriminated unions over optional-field soup. Model states as unions: `{status:'ok', data} | {status:'error', code}`. SHOULD.
- Shared DTOs live in `src/types/**` and are the contract between server and components. Never leak Prisma model types into components. MUST.
- Money: `bigint` paise everywhere internally; convert at the display boundary only, via `lib/money.ts`. Floats for currency are forbidden. MUST NOT.
- Dates: store and pass `Date` or ISO strings; never construct `new Date()` inside `domain/` — the clock is injected. MUST.
- Enums: use string literal unions, not TS `enum`. SHOULD.

---

## 4. React / Next.js Rules

- Server Components are the default. Add `'use client'` only when the component needs state, effects, event handlers, or browser APIs. MUST.
- Push `'use client'` as far down the tree as possible. Never mark a page or layout as a client component to make one button work. MUST NOT.
- No client-side fetching for primary page content. Load in the server component. MUST NOT.
- No `useEffect` for data fetching. The only sanctioned `useEffect` uses are subscriptions, focus management, and stream handling. SHOULD NOT.
- URL is the state store for filters, window, sort, pagination, and selection (`nuqs`). Do not duplicate URL state in `useState`. MUST.
- Every list has a keyed `key` from a stable ID — never the array index. MUST.
- Every async boundary has a `loading.tsx` skeleton and an `error.tsx`. MUST.
- AI panels get their own Suspense + error boundary so an AI failure cannot blank a page. MUST.
- Components are presentational: they receive data, they do not compute risk. A component may format; it may not decide. MUST.
- No inline styles for anything expressible in tokens. Use Tailwind classes bound to the design tokens. SHOULD.
- Accessibility: every interactive element is keyboard-reachable; dialogs trap focus; tables have headers; severity is never communicated by colour alone (colour + label + icon). MUST.

---

## 5. API Rules

- Every route handler and server action begins with, in this order: (1) session check, (2) role check, (3) Zod input parse, (4) rate limit if AI/auth. MUST.
- Never trust the client for identity, role, tenancy, or entity ownership. Re-derive server-side. MUST.
- Response shape is always `{ data }` or `{ error: { code, message } }` with `code` from the closed enum in `Architecture.md` §11. MUST.
- Error messages returned to the client MUST NOT contain stack traces, SQL, prompt text, model output, or internal IDs that were not already visible to the user.
- Mutations from UI forms use Server Actions; streaming and tool loops use Route Handlers. Don't mix. SHOULD.
- Pagination is mandatory on any list endpoint; default 50, max 200. MUST.
- All list endpoints accept only typed, enumerated filter params. No free-form query strings, no client-supplied `orderBy` strings. MUST.
- Idempotency: mutations that create records take a client-supplied key where retries are plausible (case creation). SHOULD.
- `revalidatePath` / `revalidateTag` after every mutation that changes rendered data. MUST.

---

## 6. Database Rules

- Schema changes go through Prisma migrations, committed with the code that uses them. `db push` against a shared DB is forbidden. MUST NOT.
- Every foreign key is declared in the schema with an explicit `onDelete` policy. MUST.
- Index anything you filter or sort by. Adding a query without checking the index is a defect. MUST.
- Raw SQL is allowed **only** for the entity-graph recursive CTE and time-bucket aggregation, must be parameterised, and must carry a comment explaining why the ORM is insufficient. Anything else: use Prisma. MUST.
- No `SELECT *` semantics — always `select`/`include` the fields you need. Over-fetching into an AI evidence pack is both a cost and a leakage risk. MUST.
- Append-only tables (`AuditLog`, `Decision`, `CaseNote`, `EvidenceBundle`) MUST NOT have update or delete methods in their service. Corrections are new rows.
- N+1 queries are defects. Batch with `in` clauses or a single join. MUST.
- Transactions (`prisma.$transaction`) wrap any multi-write operation that must not partially apply — decisions, case creation, scoring batches. MUST.
- Seed data is generated from a fixed PRNG seed. A seed run must be byte-reproducible. MUST.

---

## 7. AI / LLM Rules

These are the rules most likely to be violated by a coding agent moving fast. Treat them as hard gates.

1. **Server-only.** The Anthropic SDK may be imported only under `src/ai/**` (which imports `'server-only'`). Never in a component, never in a client module, never behind a `NEXT_PUBLIC_` variable. MUST.
2. **Structured output always.** Every call requests JSON matching a Zod schema in `src/ai/schemas/`. Free-text responses are never rendered. MUST.
3. **Evidence-bound.** Every generation receives an `EvidencePack` with stable IDs. The system prompt instructs the model to cite IDs for every factual claim and to write `"Insufficient evidence"` when it cannot. MUST.
4. **Grounding validation is mandatory.** Post-generation, resolve every `evidenceRef` against the database; drop unresolvable claims; log the failure; if >50% of claims drop, render the error state. Shipping a generation path without grounding validation is the single most serious defect in this codebase. MUST.
5. **No AI-computed numbers.** Numeric values in AI output must be references into `pack.computed` / `pack.records`, and are cross-checked. If the model writes a number not present in the pack, strip the claim. MUST.
6. **No AI writes.** The AI layer has no write access to domain tables. It may write only to `AiGeneration` and (via the audit service) `AuditLog`. MUST NOT.
7. **Tools are read-only, typed, and capped.** Every copilot tool validates args with Zod, enforces `limit ≤ documented max`, and re-checks authorization server-side. A tool that accepts raw SQL, a raw filter string, or an unbounded limit MUST NOT be added.
8. **Prompt injection defence.** All data-sourced free text is wrapped in `<untrusted_data>` with a standing instruction that its contents are never instructions. Model-supplied entity IDs are validated against scope before use. MUST.
9. **Scope enforcement.** The copilot answers risk questions about the current investigation context only. Out-of-scope questions get a scope refusal, not a best effort. MUST.
10. **Provenance.** Persist model ID, prompt version, evidence hash, tokens, latency, and grounding-failure count for every generation. MUST.
11. **No silent fallbacks.** On AI failure, render a typed error state. Never substitute a template, a canned string, or a "reasonable guess". MUST NOT.
12. **Prompts live in `src/ai/prompts/` as versioned exported constants.** No inline prompt strings scattered in handlers. Changing a prompt bumps `promptVersion`. MUST.
13. **Model selection is config, not literal.** Read from `env.AI_MODEL_SYNTHESIS` / `env.AI_MODEL_COPILOT`. Never hardcode a model ID in a handler. MUST.
14. **Token discipline.** Cap context at `AI_MAX_CONTEXT_TOKENS`; truncate evidence by relevance rank; disclose truncation in the response. MUST.
15. **Temperature.** Use low temperature (≤0.3) for all analytical generations. Creativity is not a virtue here. SHOULD.
16. **The model never sees secrets, raw PII, full emails, or anything resembling card data.** Evidence packs carry masked/tokenised fields only. MUST.

---

## 8. Risk Engine Rules

1. Rules are **pure**: no I/O, no `Date.now()`, no `Math.random()`, no Prisma. Everything comes from `EvaluationContext`. MUST.
2. Every rule returns `normalizedSeverity ∈ [0,1]` derived from a documented mapping function, plus `observedValue`, `threshold`, `baseline`, `label`, and `evidenceRefs`. A rule returning a bare boolean is incomplete. MUST.
3. Every rule has a `description` in plain English that a non-engineer can read, rendered verbatim in the Rules UI. MUST.
4. Thresholds live in `rule.params` and are seeded into the `Rule` table. Magic numbers inside `evaluate()` are forbidden. MUST NOT.
5. The aggregation formula (PRD RS-1) lives in exactly one function, `domain/risk-engine/score.ts#aggregate`. It MUST NOT be re-implemented anywhere, including in the UI.
6. Score decomposition must always be recoverable: displayed score = aggregate of displayed signals. If the UI shows a score without a path to its signals, that is a defect. MUST.
7. Adding or changing a rule requires: the rule module, a registry entry, a `Rule` seed row, unit tests (fires / does not fire / boundary), and a `ruleSetVersion` bump. MUST.
8. Thin history (< 5 prior transactions) must use portfolio baselines and lower confidence, and the UI must label it. MUST.
9. Historical scores are never silently rewritten by a rule change. Rescoring is an explicit, audited admin action. MUST.
10. No ML model may be introduced in MVP. Any future model must expose per-feature contributions. MUST NOT (for MVP).

---

## 9. Security Rules

- Secrets come only from `process.env` via the Zod-validated `lib/env.ts`. Hardcoded keys, tokens, or passwords are a hard stop. MUST NOT.
- No secret, key, or credential may be prefixed `NEXT_PUBLIC_`. MUST NOT.
- `.env`, `.env.local`, and any dump/export file are git-ignored. Never commit a `.env`. MUST NOT.
- Every server entry point calls `requireRole()`. Middleware is defence in depth, not the check. MUST.
- All input validated with Zod at the boundary, including AI tool arguments and URL params. MUST.
- Never log: full emails, IPs, card fingerprints, session tokens, prompt contents with data, or raw model output. Use the masking serializer. MUST NOT.
- Errors returned to clients are typed codes; details stay in server logs. MUST.
- Rate limit AI endpoints and auth endpoints. MUST.
- Audit-log every decision, rule change, auth event, AI generation, and demo reset. MUST.
- Synthetic data only. No real PII, no live Razorpay credentials, no production API calls. If a task appears to require real payment credentials, stop and ask. MUST.
- Never store a PAN, CVV, or full card number — even fake ones. Fingerprint + last4 + BIN country only. MUST NOT.
- Dependencies: no package that phones home, no analytics SDK, no error reporter that ships payloads containing evidence packs. MUST NOT.

---

## 10. Error Handling Rules

- One error hierarchy in `lib/errors.ts`: `AppError` → `ValidationError`, `ForbiddenError`, `UnauthenticatedError`, `NotFoundError`, `RateLimitError`, `AiError`, `DomainError`. MUST.
- `domain/` throws only `DomainError`. It never throws framework or Prisma errors. MUST.
- Every boundary catches, logs with a `requestId`, and returns a typed error. Never `catch {}`. MUST NOT.
- Never swallow an error to keep the UI green. A silent failure in a risk system is worse than a visible one. MUST NOT.
- Prisma `P2025` maps to `NotFoundError`; unique-violation `P2002` maps to `ConflictError`. MUST.
- Every route segment has an `error.tsx` with a recovery action. MUST.
- User-facing error copy states what happened and what to do next — no raw codes as the only message. SHOULD.

---

## 11. Testing Rules

Test what breaks the product, not what pads coverage.

- **Mandatory unit tests:** every risk rule (fires / does not fire / boundary / thin-history), the aggregation formula, every statistics function, anomaly classification thresholds, entity-link derivation, and the grounding validator (including a "model cited a fake ID" case). MUST.
- **Mandatory integration tests:** authorization matrix (each role × each protected route), decision immutability, alert deduplication. MUST.
- **Mandatory e2e:** one Playwright spec walking the full demo path (login → overview → alert → investigation → copilot → case → decision). MUST.
- AI generation tests use **recorded fixtures**, never live API calls in CI. MUST.
- Tests use the seeded dataset with a fixed PRNG seed; a test that depends on wall-clock time or random data is a defect. MUST NOT.
- Do not write snapshot tests of AI prose. Test the schema, the grounding, and the failure modes. MUST NOT.
- A rule change without a test change is rejected. MUST.

---

## 12. Git Rules

- Conventional commits: `feat(risk-engine): add impossible-travel rule`. MUST.
- One logical change per commit. Schema + code + test + doc update for that change travel together. SHOULD.
- Never commit: `.env`, `node_modules`, build output, database dumps, API keys, or generated seed JSON. MUST NOT.
- Branch per phase: `phase/3-risk-engine`. SHOULD.
- Never force-push a shared branch. Never rewrite history someone else has pulled. MUST NOT.
- Do not commit or push unless explicitly asked. MUST NOT.
- If a change alters behaviour described in `PRD.md`/`Architecture.md`, update the doc in the same commit. MUST.

---

## 13. Dependency Rules

### Allowed (already chosen — use these, don't shop around)

`next` · `react` · `typescript` · `tailwindcss` · `@radix-ui/*` (via shadcn) · `class-variance-authority` · `clsx` · `tailwind-merge` · `lucide-react` · `recharts` · `@tanstack/react-table` · `@prisma/client` + `prisma` · `zod` · `next-auth@5` · `@anthropic-ai/sdk` · `argon2` · `nuqs` · `date-fns` · `vitest` · `@playwright/test` · `eslint` + `prettier`.

### Discouraged (needs a written justification in the PR description)

Any state manager (Redux/Zustand/Jotai) · any additional charting library · `moment` · `lodash` (write the three functions you need) · any CSS-in-JS runtime · `axios` (use `fetch`) · any component library beyond shadcn.

### Prohibited (do not add)

Any package that adds a second UI paradigm · any analytics/telemetry SDK that transmits data off-box · any package that requires a paid third-party service on the demo critical path · any ML/inference library (`tensorflow`, `onnxruntime`) · any package pulling in a second ORM or query builder · unmaintained packages (no release in 18 months) · any package with a known critical CVE · `eval`-based templating.

### Process

- Adding a dependency requires: what it does, why the allowed set is insufficient, bundle/serverside cost, and maintenance status. Then update this file's Allowed list in the same commit. MUST.
- Never add a dependency to solve a 20-line problem. SHOULD.
- Lockfile is committed and never hand-edited. MUST.

---

## 14. UI Rules

- Implement `Design.md` tokens as CSS variables in `globals.css`; consume via Tailwind. Never hardcode a hex value in a component. MUST NOT.
- Risk severity uses the four canonical bands (Low / Elevated / High / Critical) with their designated tokens, and always renders as colour **+ label** (+ icon where space permits). MUST.
- AI-generated content is always inside a `components/ai/*` container that visually marks it as AI output, per `Design.md`. Blending AI prose into computed content is forbidden. MUST NOT.
- Every score display links to its decomposition. Every AI claim exposes its evidence in ≤2 clicks. MUST.
- Decision controls (Approve/Reject/Escalate/False positive) are visually and structurally separated from AI recommendation text, and require an explicit click — never a default-focused primary that can be triggered by an errant Enter. MUST.
- Destructive or consequential actions require confirmation with a stated consequence. MUST.
- Tables are dense by default (compact row height, tabular numerals, right-aligned numbers), sortable, and keyboard-navigable. MUST.
- Every list view has a designed empty state, loading skeleton, and error state. No spinner-only screens, no blank pages. MUST.
- Forbidden aesthetics (from `Design.md`): purple AI gradients, glassmorphism, glow effects, oversized rounded cards, decorative AI graphics, animated "thinking" flourishes, emoji in the product chrome. MUST NOT.
- Animation only where it communicates state change (streaming, value updates, panel transitions), ≤200ms, respecting `prefers-reduced-motion`. SHOULD.
- Desktop-first layout; degrade gracefully below 1024px by stacking panels, not by hiding data. MUST.

---

## 15. Performance Rules

- Meet the `PRD.md` NFR targets; treat them as acceptance criteria, not aspirations. MUST.
- Server-render primary content; do not ship data to the client to render it there. MUST.
- Paginate everything. Virtualise any table that can exceed 200 rows. MUST.
- No N+1 queries; batch and join. MUST.
- Cache AI generations by `(kind, scopeId, window, datasetVersion)`. Never regenerate a brief on every render. MUST.
- Materialise expensive aggregates (`PortfolioMetric`, `Baseline`) at seed/recompute time rather than per request. SHOULD.
- Measure before optimising; do not add memoisation without a profile showing it matters. SHOULD NOT.
- Keep the client bundle lean: no chart library on pages without charts, dynamic-import the entity graph. SHOULD.

---

## 16. Data Integrity Rules

1. **No fabricated data in any production path.** Placeholder or mock data may exist only under `prisma/seed/**` and `tests/**`. A component that renders a hardcoded metric because the query wasn't wired yet is a defect, not a stub. MUST NOT.
2. **Empty is empty.** If there is no data, render the empty state. Never fill a gap with a plausible-looking number. MUST NOT.
3. **Every displayed number traces to a stored, computed value** with a query you can point to. MUST.
4. **Synthetic data is clearly labelled** in the UI (a "Demo dataset" indicator in the shell) so no viewer mistakes it for live payments. MUST.
5. **Seed scenarios must be discovered, not hardcoded.** No scenario may be surfaced by an `if (customerId === 'cust_demo_ring')` shortcut anywhere in app code. The engine finds it or it doesn't ship. MUST NOT.
6. **Evidence refs must resolve.** A ref pointing at a nonexistent record is a grounding failure, logged and dropped. MUST.
7. **Immutability.** Audit entries, decisions, notes, and evidence bundles are never updated or deleted. MUST NOT.
8. **Reproducibility.** Same seed + same rule version ⇒ identical scores. If a run is not reproducible, find the nondeterminism (clock, random, map iteration order) and remove it. MUST.

---

## 17. When to Ask for Clarification — and When Not To

### Ask (stop and ask before proceeding)

- The task requires real Razorpay credentials, live API access, or real customer data.
- The task would auto-execute a financial action (block, refund, hold, settle) without a human gate.
- The task contradicts a Prime Directive (e.g. "just have the AI estimate the risk score").
- The task requires a schema change that breaks existing scores or audit history.
- The task requires adding a prohibited dependency or a paid third-party service on the demo path.
- Two of the five documents genuinely conflict and the resolution changes the data model.
- The requested scope is materially larger than the current phase and would leave the app unshippable.

### Do not ask — decide and proceed

- Naming, file placement within the documented structure, and internal function signatures.
- Which allowed library to use for a task the allowed list already covers.
- Copy wording, empty-state text, chart choice within the design system.
- Test structure and fixture design.
- Anything already specified in `PRD.md`, `Architecture.md`, `Phases.md`, or `Design.md` — read the document instead of asking.
- Small refactors strictly inside the file you were asked to change.

When you do proceed under an assumption, state the assumption in one line in your summary. Do not bury it.

---

## 18. Avoiding Hallucination (rules for the coding agent itself)

- Do not invent APIs, config keys, Prisma methods, or library options. If unsure, read the source or the types in `node_modules`, or check the docs. MUST.
- Do not claim a test passed, a build succeeded, or a feature works unless you ran it and saw the output. Report the actual result, including failures. MUST.
- Do not write code against a schema field that does not exist in `prisma/schema.prisma`. Read the schema. MUST.
- Do not assume a component or util exists — grep for it. Duplicating an existing helper is a defect. MUST.
- When you cannot verify something, say so explicitly rather than asserting it. MUST.
- Do not fill an unimplemented function with a plausible return value. Throw `new Error('not implemented')` or implement it. MUST.

---

## 19. Preserving Existing Functionality

- Before changing a shared module (`domain/risk-engine/score.ts`, `lib/errors.ts`, `types/*`), find every caller and check each one. MUST.
- Never change a rule's `id` — it is referenced by persisted signals, alerts, and audit rows. Deprecate and add instead. MUST NOT.
- Never change the aggregation formula, band boundaries, or exposure formula without bumping `ruleSetVersion` and updating `PRD.md` RS-1 in the same commit. MUST.
- Never remove a field that appears in a stored `EvidenceBundle` snapshot or `AiGeneration.output`. MUST NOT.
- Migrations must be additive where possible; destructive migrations require an explicit instruction. MUST.
- Do not "improve" working code you were not asked to touch. MUST NOT.

---

## 20. How to Validate a Change Before Declaring It Done

Run, in order, and report the real output:

```bash
pnpm typecheck && pnpm lint && pnpm test
```

Then, matching the change:

1. **Engine change** → unit tests for the affected rules; run `pnpm risk:recompute` and confirm the six seed scenarios still surface in the top alerts.
2. **Schema change** → migration applies cleanly on a fresh DB; `pnpm db:reset` completes; seed reproducibility holds.
3. **AI change** → schema-validation tests pass; grounding tests pass including the fake-ID case; confirm the panel degrades correctly with `AI_ENABLED=false`.
4. **UI change** → check loading, empty, and error states; check keyboard navigation; check at 1280px and 1024px.
5. **Auth/API change** → run the authorization matrix test; confirm no route responds without a session.
6. **Any change** → run the Playwright demo path.

Then update `Memory.md` (once implementation has begun) with: what changed, decisions made, anything broken, and the next recommended task.

**A change is "done" when it is typed, linted, tested, verified against the demo path, and documented — not when it compiles.**
