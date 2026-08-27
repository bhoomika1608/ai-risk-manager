# Design — AI Risk Manager

**Visual & Interaction Design Specification · v1.0**
This document describes _this_ product's interface, not generic design-system advice. Every token here is implemented as a CSS variable in `src/app/globals.css` and consumed through Tailwind. `Rules.md` §14 forbids hardcoded values in components.

---

## 1. Design Philosophy

### The feeling we are engineering

An operator opening this product at 09:30 should feel the way they feel opening a trading terminal or a SOC console: **this is an instrument, and it is telling me the truth.**

Four properties, in priority order:

1. **Legibility under pressure.** Someone is scanning for the one thing that matters among two hundred that don't. Hierarchy does the work; colour is reserved for meaning.
2. **Density with air.** A risk analyst wants more rows per screen, not fewer. Density comes from tight vertical rhythm and small type — never from removing whitespace between logical groups.
3. **Provenance made visible.** Computed truth and AI reasoning must never look the same. This is a _design_ requirement before it is a technical one.
4. **Restraint as a trust signal.** Financial software earns credibility by looking like it has nothing to prove. No gradients selling intelligence, no glow selling AI.

### Three design laws

- **Colour means severity. Nothing else.** If a colour appears and does not encode risk, state, or direction, delete it.
- **Every number is accountable.** A figure on screen either links to its decomposition or is not shown.
- **AI content lives in a visible container.** It is always framed, always labelled, always separable from computed data at a glance.

### Anti-patterns — explicitly forbidden

Purple/violet AI gradients · glassmorphism and blur panels · glow, neon, or shimmer · sparkle/wand iconography · animated "AI thinking" flourishes · oversized rounded cards (>10px radius) · full-width hero sections · pastel dashboards · decorative illustrations · emoji in product chrome · more than four accent hues on one screen · charts that exist to look busy.

### Reference points

Bloomberg Terminal (density, tabular discipline) · Stripe Dashboard (typographic restraint) · Datadog / Grafana (severity encoding, dark-mode legibility) · Linear (interaction crispness) · Razorpay Dashboard (fintech familiarity for Indian payment operators).

---

## 2. Colour Palette

**Dark is the primary theme** — risk operators work long shifts on large screens, and severity colours separate more cleanly against a dark ground. Light mode is fully supported for merchants and for demo projection.

### 2.1 Neutrals — Dark theme (default)

| Token                 | Value     | Use                                 |
| --------------------- | --------- | ----------------------------------- |
| `--bg-base`           | `#0A0D12` | App background, deepest layer       |
| `--bg-surface`        | `#11151C` | Panels, cards, table container      |
| `--bg-surface-raised` | `#171C25` | Popovers, dialogs, hovered rows     |
| `--bg-surface-sunken` | `#070A0E` | Code/evidence blocks, table headers |
| `--bg-inset`          | `#0D1117` | Inputs, wells                       |
| `--border-subtle`     | `#1D242E` | Row dividers, internal separators   |
| `--border-default`    | `#28313D` | Panel borders, input borders        |
| `--border-strong`     | `#3A4657` | Focused/active borders              |
| `--text-primary`      | `#E8EDF4` | Headings, values, primary data      |
| `--text-secondary`    | `#9AA7B8` | Labels, secondary data              |
| `--text-tertiary`     | `#7b8899` | Metadata, timestamps, captions      |
| `--text-disabled`     | `#48525F` | Disabled state                      |
| `--text-inverse`      | `#0A0D12` | Text on solid accent fills          |

### 2.2 Neutrals — Light theme

| Token                 | Value                   |
| --------------------- | ----------------------- |
| `--bg-base`           | `#F7F9FB`               |
| `--bg-surface`        | `#FFFFFF`               |
| `--bg-surface-raised` | `#FFFFFF` (with shadow) |
| `--bg-surface-sunken` | `#F1F4F8`               |
| `--bg-inset`          | `#F7F9FB`               |
| `--border-subtle`     | `#E7ECF2`               |
| `--border-default`    | `#D5DDE7`               |
| `--border-strong`     | `#B4C0CE`               |
| `--text-primary`      | `#0E1420`               |
| `--text-secondary`    | `#4A5768`               |
| `--text-tertiary`     | `#6E7C8E`               |
| `--text-disabled`     | `#A2AEBC`               |
| `--text-inverse`      | `#FFFFFF`               |

### 2.3 Primary — Signal Blue

A precise, cool blue. It reads as instrumentation, not marketing. Used for interactive affordances, focus, selection, and the primary series in charts. **Never used to indicate risk.**

| Token           | Dark      | Light     | Use                                |
| --------------- | --------- | --------- | ---------------------------------- |
| `--primary-50`  | `#0C1E33` | `#EDF5FF` | Selected row tint                  |
| `--primary-200` | `#1B3B63` | `#BEDBFF` | Subtle fills                       |
| `--primary-500` | `#2E8AF6` | `#1B72E8` | Primary buttons, links, focus ring |
| `--primary-600` | `#1D74DC` | `#1560CC` | Hover                              |
| `--primary-700` | `#155CB0` | `#114FA8` | Active/pressed                     |
| `--primary-fg`  | `#FFFFFF` | `#FFFFFF` | Text on primary fill               |

### 2.4 Secondary — Graphite & Slate Accent

| Token             | Dark      | Light     | Use                                         |
| ----------------- | --------- | --------- | ------------------------------------------- |
| `--accent-slate`  | `#5B6B80` | `#5B6B80` | Secondary buttons, inactive chart series    |
| `--accent-teal`   | `#1FA8A0` | `#12867F` | Positive/improving deltas, "resolved" state |
| `--accent-indigo` | `#4C6FD6` | `#3B5BC4` | Secondary chart series only                 |

_(Indigo is the closest this palette comes to purple, and it is confined to chart series — never to AI framing.)_

### 2.5 Risk Severity — the semantic core

Four bands, matching `RiskScore.band` exactly. Each has a solid, a subtle background, and a border, so severity reads identically in badges, table rows, gauges, and charts.

| Band         | Score  | `--risk-*` solid | Subtle bg (dark) | Border    | Light-mode solid |
| ------------ | ------ | ---------------- | ---------------- | --------- | ---------------- |
| **Low**      | 0–29   | `#1FA86B`        | `#0C2A1D`        | `#17593C` | `#0F7245`        |
| **Elevated** | 30–59  | `#D9A017`        | `#2C2308`        | `#6B5310` | `#8A5F00`        |
| **High**     | 60–84  | `#E2733A`        | `#2F1A0C`        | `#7A421D` | `#AD4809`        |
| **Critical** | 85–100 | `#E75757`        | `#301213`        | `#7C2727` | `#C42B2B`        |

_Values verified against their own subtle backgrounds at WCAG AA (≥4.5:1) in both themes;
the light-mode solids are darkened relative to their dark-mode counterparts because they
carry text on a near-white ground._

**Rules for severity colour**

- Severity is **never** communicated by colour alone: always colour + text label, plus an icon where space allows (`Rules.md` §14).
- Critical red is reserved for the Critical band and for destructive confirmations. It is never used for a delete icon on a benign action, a chart axis, or decoration.
- Only one Critical element competes for attention per viewport region. If everything is red, nothing is.
- Alert severity (Critical/High/Medium/Low) maps onto the same four tokens: Critical→Critical, High→High, Medium→Elevated, Low→Low.

### 2.6 Status & Feedback

| Token             | Value (dark) | Use                                     |
| ----------------- | ------------ | --------------------------------------- |
| `--success`       | `#1FA86B`    | Confirmed, resolved, approved           |
| `--warning`       | `#D9A017`    | Needs attention, thin history, degraded |
| `--danger`        | `#E75757`    | Failure, rejection, destructive         |
| `--info`          | `#2E8AF6`    | Neutral information                     |
| `--neutral-state` | `#5B6B80`    | Closed, archived, no action             |

### 2.7 Direction & Delta

| Token            | Value             | Meaning                                                                           |
| ---------------- | ----------------- | --------------------------------------------------------------------------------- |
| `--delta-worse`  | `#E2733A`         | Risk increased (up is bad here — this is a risk product, not a revenue dashboard) |
| `--delta-better` | `#1FA86B`         | Risk decreased                                                                    |
| `--delta-flat`   | `--text-tertiary` | Within ±2%                                                                        |

Deltas always render as `▲ 18%` / `▼ 6%` / `— 0.4%` with an explicit comparison label ("vs. prior 7d"), never as a bare coloured number.

### 2.8 AI Layer — deliberately not a colour

AI content is distinguished by **structure, not hue**: a `--border-default` frame with a 2px left rule in `--accent-slate`, a `--bg-surface-sunken` ground, and an uppercase micro-label. There is no "AI colour", no gradient, and no glow. The one AI-specific token is:

| Token                | Value             | Use                            |
| -------------------- | ----------------- | ------------------------------ |
| `--ai-rule`          | `#5B6B80`         | 2px left rule on AI containers |
| `--ai-label`         | `--text-tertiary` | "AI ANALYSIS" micro-label      |
| `--evidence-chip-bg` | `--primary-50`    | Evidence reference chips       |
| `--evidence-chip-fg` | `--primary-500`   | Evidence chip text             |

**Why:** the moment AI output gets its own colour, it starts to look like a feature being sold. It should look like a section of a report written by an analyst — credible, plain, and citable.

---

## 3. Typography

### Families

| Role                                    | Stack                                                                                             |
| --------------------------------------- | ------------------------------------------------------------------------------------------------- |
| UI / body                               | `Inter var, -apple-system, "Segoe UI", system-ui, sans-serif`                                     |
| Numeric / tabular                       | `Inter var` with `font-variant-numeric: tabular-nums` — **mandatory for every column of numbers** |
| Mono (IDs, hashes, evidence refs, code) | `"JetBrains Mono", "SF Mono", ui-monospace, monospace`                                            |

Transaction IDs, customer IDs, device fingerprints, evidence refs, and hashes are **always mono**. This is functional: it makes IDs scannable and visually marks them as machine identifiers.

### Weights

`400` body · `500` emphasis and table headers · `600` panel titles and metric values · `700` page titles and the composite score only. Nothing above 700.

### Type scale (rem, 16px base)

| Token            | Size / line-height                 | Use                                            |
| ---------------- | ---------------------------------- | ---------------------------------------------- |
| `--text-display` | 40 / 44, w700, `-0.02em`           | Composite risk score numeral only              |
| `--text-h1`      | 24 / 32, w600                      | Page title                                     |
| `--text-h2`      | 18 / 26, w600                      | Panel title                                    |
| `--text-h3`      | 15 / 22, w600                      | Sub-section, card title                        |
| `--text-body`    | 14 / 21, w400                      | Default body, AI prose                         |
| `--text-body-sm` | 13 / 19, w400                      | Table cells, dense content                     |
| `--text-label`   | 12 / 16, w500                      | Field labels, metric captions                  |
| `--text-micro`   | 11 / 14, w500, `0.06em`, uppercase | Section eyebrows, "AI ANALYSIS", table headers |
| `--text-mono-sm` | 12 / 18, mono                      | IDs, evidence refs                             |

### Rules

- Body text ≤ 72ch line length. AI briefs are prose and must remain readable — never full-viewport width.
- Numbers in tables: right-aligned, tabular numerals, consistent decimal places within a column.
- Currency: `₹2,84,500` — Indian grouping, no decimals above ₹1,000, never abbreviated in tables (abbreviation is allowed only in metric tiles: `₹2.8L`).
- Timestamps: `22 Aug, 14:32 IST` in lists; full ISO on hover.
- No text below 11px anywhere.
- Sentence case for all UI copy. Title Case only for proper nouns. No ALL CAPS except the `--text-micro` eyebrow style.

---

## 4. Spacing, Radius, Shadow, Layout

### Spacing scale (4px base)

`0 · 2 · 4 · 6 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64`

| Context                 | Spacing                      |
| ----------------------- | ---------------------------- |
| Inside a badge/chip     | 2–6                          |
| Between label and value | 4                            |
| Inside a panel          | 16 (compact) / 20 (standard) |
| Between panels          | 16                           |
| Page gutter             | 24                           |
| Between major sections  | 32                           |

### Radius — deliberately tight

| Token           | Value | Use                               |
| --------------- | ----- | --------------------------------- |
| `--radius-xs`   | 3px   | Badges, chips, tags               |
| `--radius-sm`   | 4px   | Buttons, inputs, table containers |
| `--radius-md`   | 6px   | Panels, cards                     |
| `--radius-lg`   | 8px   | Dialogs, sheets                   |
| `--radius-full` | 999px | Status dots and avatars only      |

**Nothing exceeds 8px.** Large radii read as consumer software.

### Shadow — minimal; borders do the work

| Token           | Value                         | Use                                |
| --------------- | ----------------------------- | ---------------------------------- |
| `--shadow-none` | none                          | Panels in dark theme (border only) |
| `--shadow-sm`   | `0 1px 2px rgba(0,0,0,.30)`   | Light-theme panels                 |
| `--shadow-md`   | `0 4px 12px rgba(0,0,0,.35)`  | Popovers, dropdowns                |
| `--shadow-lg`   | `0 12px 32px rgba(0,0,0,.45)` | Dialogs, sheets                    |

Depth in dark mode comes from surface-value steps and 1px borders, not from shadow.

### Layout

- **App shell:** fixed 232px sidebar · 52px top bar · fluid content, max-width 1600px, 24px gutters.
- **Grid:** 12-column, 16px gap.
- **Overview:** score panel spans 4 cols; metric tiles 2 cols each (4 across); AI brief 8 cols; alert queue full width.
- **Investigation:** three panes — 280px entity/signals · fluid centre tabs · 360px right rail (Copilot + notes). The right rail collapses below 1280px.
- **Vertical rhythm:** table row 36px (compact) / 44px (comfortable, user-toggleable, persisted).

---

## 5. Icons

- **Library:** `lucide-react`, exclusively. 16px default, 14px inline with text, 20px for nav.
- **Stroke:** 1.5px. Never filled except status dots.
- **Semantic set (fixed — same icon always means the same thing):**
  `shield-alert` risk · `triangle-alert` critical · `activity` anomaly · `git-branch` entity graph · `search` investigation · `folder-open` case · `file-text` evidence · `sliders-horizontal` rules · `trending-up` / `trending-down` delta · `smartphone` device · `map-pin` geo · `credit-card` payment method · `user-round` customer · `clock` timeline · `check` approve · `x` reject · `arrow-up-right` escalate · `flag-off` false positive · `link-2` linked entity · `sparkles` **forbidden**.
- Icons never carry meaning alone — always paired with a label or an accessible name.

---

## 6. Charts

**Library:** Recharts. **Maximum four charts in the entire product** (`PRD.md` §6.10). A chart that does not change a decision is deleted.

### Sanctioned charts

| Chart                      | Type                        | Where                               |
| -------------------------- | --------------------------- | ----------------------------------- |
| Risk score over time       | Line + threshold band       | Overview (sparkline), Trends (full) |
| Anomalies by type          | Horizontal bar              | Trends, Anomaly feed                |
| Customer risk distribution | Histogram, coloured by band | Trends                              |
| Geographic concentration   | Ranked bar (not a map)      | Trends                              |

_A map is explicitly rejected: it looks impressive and communicates less than a ranked bar at this data scale._

### Chart rules

- Series colours: `--primary-500` (primary), `--accent-indigo` (secondary), `--accent-slate` (baseline/comparison). Risk-band colours only when the series _is_ a risk band.
- Grid: horizontal only, `--border-subtle`, 1px. No vertical grid. No chart borders.
- Axes: `--text-tertiary`, `--text-micro`. Y-axis starts at zero unless truncation is labelled.
- **No 3D, no donuts, no pie charts, no area gradients, no drop shadows, no animated entrance beyond a 150ms fade.**
- Tooltips: `--bg-surface-raised`, 1px `--border-default`, tabular numerals, exact values, and the comparison baseline.
- Threshold bands (e.g. the "High" region) render as a 6%-opacity band in the band's colour with a labelled dashed boundary.
- Every chart has a one-line caption stating what it is measured against ("vs. 30-day baseline").
- Loading = skeleton at the chart's exact final height. Charts must never cause layout shift.

---

## 7. Tables

Tables are the primary interface of this product. They get the most design attention.

### Structure

- Header: `--bg-surface-sunken`, `--text-micro` uppercase, `--text-secondary`, sticky, 32px, bottom border `--border-default`.
- Rows: 36px compact (default) / 44px comfortable. Divider `--border-subtle`. Hover `--bg-surface-raised`. Selected `--primary-50` with a 2px `--primary-500` left rule.
- Zebra striping is **not** used — it competes with severity encoding.
- Numeric columns right-aligned, tabular numerals. Currency columns include the symbol in the header, not in every cell, where space is tight.
- IDs in mono, truncated to 12 chars with a copy affordance on hover and the full value in a tooltip.
- Risk score column: numeral + a 3px band-coloured bar, sorted descending by default in risk contexts.

### Behaviour

- Server-side sort, filter, and pagination; all state in the URL.
- Column visibility toggle, persisted per user per table.
- Row click opens detail (drawer for quick inspection, page for investigation). Modifier-click opens in a new tab.
- Full keyboard navigation: arrows move, `Enter` opens, `Space` selects, `/` focuses search.
- Bulk selection only where a bulk action exists (alert assignment). No orphan checkboxes.
- Virtualise beyond 200 rows.
- Every table has a designed empty state and a filtered-to-zero state (which offers "clear filters").

---

## 8. Badges & Chips

| Variant           | Appearance                                                  | Use                                                    |
| ----------------- | ----------------------------------------------------------- | ------------------------------------------------------ |
| **Risk band**     | Subtle bg + 1px band border + band-coloured 6px dot + label | `Critical`, `High`, `Elevated`, `Low`                  |
| **Status**        | Outline, `--text-secondary`, 3px radius                     | `New`, `Investigating`, `Pending Decision`, `Resolved` |
| **Evidence chip** | `--evidence-chip-bg`, mono 12px, link icon, hover underline | `txn_8f2a1c`, `dev_7f31`                               |
| **Rule tag**      | `--bg-surface-sunken`, mono, `--text-secondary`             | `VEL_BURST_10M`                                        |
| **Confidence**    | 3-segment meter + numeric                                   | `0.81`                                                 |
| **Count**         | Filled `--accent-slate`, tabular                            | dedup counts, queue counts                             |
| **Demo dataset**  | Outline `--warning`, always visible in the top bar          | mandated by `Rules.md` §16.4                           |

Badges are 20px tall, 11px text, 6px horizontal padding, 3px radius. Never more than two badges per table cell.

---

## 9. Buttons

| Variant              | Style                                                                        | Use                                          |
| -------------------- | ---------------------------------------------------------------------------- | -------------------------------------------- |
| **Primary**          | `--primary-500` fill, `--primary-fg`, 4px radius, 32px (sm) / 36px (md)      | The single main action per view              |
| **Secondary**        | `--bg-surface-raised` fill, `--border-default` border                        | Common secondary actions                     |
| **Ghost**            | Transparent, `--text-secondary`, hover `--bg-surface-raised`                 | Tertiary, toolbar, icon buttons              |
| **Danger**           | `--danger` fill                                                              | Destructive only, always behind confirmation |
| **Decision buttons** | Custom: equal-width, outlined, with icon + label, in a bordered decision bar | Approve / Reject / Escalate / False positive |

**Rules**

- One primary button per view region. If two things look equally primary, neither is.
- Decision buttons are **never** styled as the page's primary action and are **never** auto-focused (`Rules.md` §14) — a consequential decision must not be one stray `Enter` away.
- Loading state replaces the label with a spinner **and** keeps the button width fixed (no layout shift), disabled during flight.
- Icon-only buttons require a tooltip and an `aria-label`.
- Focus ring: 2px `--primary-500` at 2px offset, on every interactive element, always visible for keyboard users.

---

## 10. Inputs & Forms

- Height 32px (sm) / 36px (md). `--bg-inset` background, `--border-default` border, 4px radius, 14px text.
- Focus: `--border-strong` + 2px `--primary-500` ring.
- Error: `--danger` border + a message below in `--text-label` `--danger`. Errors appear on blur, never on every keystroke.
- Labels sit above inputs, `--text-label`, `--text-secondary`. Placeholders are examples, never substitutes for labels.
- Required-field markers are explicit words ("required"), not bare asterisks.
- The rationale textarea on Reject/False-positive shows a live minimum-character indicator (server requires ≥10).
- Filter controls live in a toolbar bar above tables: search (with `/` shortcut), severity multi-select, status select, date-window select, and a "clear all" that appears only when filters are active.

---

## 11. Navigation

### Sidebar (232px, `--bg-surface`, right border `--border-default`)

```
AI RISK MANAGER            (wordmark, 13px w600, letterspaced)
─────────────────────
OPERATIONS
  ◆ Overview
  ◆ Alerts                 [count badge, severity-tinted]
  ◆ Cases                  [count badge]
INVESTIGATION
  ◆ Transactions
  ◆ Customers
  ◆ Anomalies
CONFIGURATION
  ◆ Risk Rules
  ◆ Trends
─────────────────────
[user] Priya · Risk Ops Manager
```

- Group headers in `--text-micro`. Items 32px, 14px text, `--text-secondary`; active item: `--text-primary`, `--bg-surface-raised`, 2px `--primary-500` left rule.
- Counts on Alerts/Cases tint to the highest severity present.
- Collapsible to 56px icon rail below 1280px.

### Top bar (52px)

Breadcrumb · global search (`⌘K`) · window selector (24h / 7d / 30d, segmented) · **Demo dataset** badge · theme toggle · user menu.

The window selector is global and persistent because "compared to what?" is the question this product exists to answer.

---

## 12. Panels & Cards

Standard panel: `--bg-surface`, 1px `--border-default`, `--radius-md`, 20px padding.
Header row: title (`--text-h3`) + optional eyebrow (`--text-micro`) on the left; actions on the right; 12px bottom margin; no header divider unless the panel scrolls internally.

| Panel type                | Distinguishing treatment                                                                                                                                                            |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Metric tile**           | 96px tall; eyebrow label, `--text-display`-adjacent value (28px w600), delta line beneath; entire tile is a link to its filtered list; hover raises the border to `--border-strong` |
| **Composite score panel** | Larger; 40px numeral, band badge, delta, and a 60px sparkline; hovering the numeral reveals the component breakdown popover                                                         |
| **Emerging pattern card** | Left rule in the pattern's band colour; pattern name, entity count, exposure, formation window, "Investigate →"                                                                     |
| **AI panel**              | `--bg-surface-sunken`, 2px `--ai-rule` left rule, `AI ANALYSIS` eyebrow, model + timestamp in `--text-micro` at the foot                                                            |
| **Evidence panel**        | Mono-heavy, `--bg-surface-sunken`, scrollable, each row copyable                                                                                                                    |

---

## 13. Modals, Dialogs, Sheets

- **Dialog:** centred, 480–640px, `--radius-lg`, `--shadow-lg`, backdrop `rgba(4,6,10,.64)` — **no blur**. Focus trapped; `Esc` closes; the primary action is never auto-focused when it is consequential.
- **Sheet (right drawer, 480px):** for quick inspection of a transaction or customer without leaving the queue. Slides in 180ms `ease-out`.
- **Confirmation dialog:** states the consequence in one sentence ("This escalates CASE-2026-0184 to Tier 2 and notifies the assigned manager. This is recorded in the audit log."), then Cancel / Confirm.
- **Command palette (`⌘K`):** search transactions, customers, cases, and rules by ID or name; jump to routes.

---

## 14. Risk Indicators

### Composite score gauge

A 40px numeral with a horizontal 4-segment band track beneath (Low/Elevated/High/Critical proportional to 30/30/25/15), with a marker at the current score. Not a radial dial — a linear track shows _where in the band_ the score sits, which a dial obscures.

### Score cell (tables)

`87` in tabular numerals + a 3px vertical band-coloured bar to its left. Compact, scannable, sortable.

### Signal row — the product's most important component

```
┌────────────────────────────────────────────────────────────────────┐
│ ▌ Amount deviation                          AMT_DEVIATION    +16   │
│   Transaction is 4.2× the customer's 30-day average                │
│   Observed 284,500  ·  Threshold 3.0σ  ·  Baseline 67,700  ·  z=4.2│
│   Evidence: txn_8f2a1c  cust_31bd90                                │
└────────────────────────────────────────────────────────────────────┘
```

Left rule in the signal's severity colour · rule name (`--text-h3`) · rule ID (mono tag) · weight contribution (right, tabular) · plain-English label · the observed / threshold / baseline triple in `--text-body-sm` `--text-secondary` · evidence chips.

**This layout is non-negotiable:** it is the visual proof that the score is not a black box.

### Confidence meter

Three 12×4px segments filling by confidence tier (<0.5 / 0.5–0.75 / >0.75) in `--accent-slate`, plus the numeric value. Below 0.5, the whole AI panel gains a `--warning` "Low confidence — thin evidence" strip.

### Delta indicator

`▲ 18%` in `--delta-worse` / `▼ 6%` in `--delta-better`, always followed by `vs. prior 7d` in `--text-tertiary`.

---

## 15. Alert Components

### Alert row (queue)

```
┌──────────────────────────────────────────────────────────────────────────┐
│ ● CRITICAL │ Device shared across 4 customer accounts        ₹6,10,000    │
│            │ dev_7f31 · linked in 38h · 11 transactions                   │
│            │ NET_LINKED_CLUSTER  DEV_SHARED_MULTI_CUST      2h ago  ×3    │
│            │                              [Assign ▾]  [Investigate →]    │
└──────────────────────────────────────────────────────────────────────────┘
```

Severity dot + label in a fixed 96px left column (so severities align vertically down the queue and can be scanned in one pass) · title `--text-h3` · exposure right-aligned tabular · context line `--text-body-sm` `--text-secondary` · rule tags · age · dedup count · actions on hover, always keyboard-reachable.

### Alert detail

Four labelled sections in fixed order — **What happened · Why it matters · Evidence · Recommended action** — because a consistent order is what lets an operator read the twentieth alert as fast as the first.

---

## 16. AI Components

### AI panel container (used by every AI surface)

```
┌─ AI ANALYSIS ────────────────────────────────────────────────────┐
▌ Risk increased 18% over the last 7 days, driven primarily by a   │
▌ device shared across four newly created accounts [dev_7f31] and  │
▌ a concentration of high-value payments from two regions          │
▌ [txn_8f2a1c] [txn_9b41d0].                                       │
▌                                                                  │
▌ Confidence ▰▰▱ 0.74 · claude-opus-5 · 22 Aug 09:31 · 6 sources   │
└──────────────────────────────────────────────────────────────────┘
```

- 2px `--ai-rule` left rule + `--bg-surface-sunken` ground + `AI ANALYSIS` eyebrow. No gradient, no icon flourish.
- **Evidence chips are inline in the prose**, in mono, and clickable. This is the single most important interaction in the product: it converts a claim into a record.
- Footer always shows confidence, model, generation time, and source count. Cached generations add a `cached` badge.
- Streaming: text appears progressively with a 2px caret; **no** typing sound, bouncing dots, or shimmer.

### AI recommendation component

```
┌─ AI RECOMMENDATION · REQUIRES HUMAN DECISION ────────────────────┐
▌ Escalate + request additional verification                       │
▌                                                                  │
▌ Rationale: Four accounts sharing dev_7f31 were created within    │
▌ 38 hours and transacted ₹6,10,000 combined. [links]              │
▌                                                                  │
▌ A human should verify:                                           │
▌  ☐ Whether the shared device is a legitimate family/office device│
▌  ☐ Whether billing addresses corroborate the link                │
▌  ☐ Whether any of the four accounts has prior successful history │
▌                                                                  │
▌ Confidence ▰▰▰ 0.81 · Reversible: yes                            │
└──────────────────────────────────────────────────────────────────┘
─────────────────────────────────────────────────────────────────── ← hard divider
DECISION            [ ✓ Approve ] [ ✗ Reject ] [ ↗ Escalate ] [ ⚑ FP ]
```

The **hard divider between AI text and decision controls is a required design element**, not decoration. It is how the interface states that the machine's output ends and the human's accountability begins.

### Copilot panel

- Lives in the investigation right rail, not as a floating bubble. It is a tool in the workspace, not an assistant hovering over it.
- Suggested-prompt chips at the top; free input at the bottom.
- Answers render as **structured findings** — claim lines with inline evidence chips — not as chat bubbles. No avatars, no "Assistant:" labels.
- A collapsible tool trace shows what was queried ("`list_transactions` · device dev_7f31 · 47 rows"). Showing the work is the trust mechanism.
- Insufficient evidence renders as a distinct `--warning`-bordered block naming what data is missing. It is never softened into a hedge.

---

## 17. Empty, Loading, Error States

### Empty states

Icon (20px, `--text-tertiary`) + one-line statement + one-line guidance + an action where one exists. No illustrations.

| Context          | Copy                                                                                                             |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- |
| No alerts        | "No open alerts in this window. — Risk signals below alerting thresholds for the last 24h."                      |
| Filtered to zero | "No results for these filters." + [Clear filters]                                                                |
| No cases         | "No cases yet. — Promote an alert to a case to start an investigation record."                                   |
| Thin history     | "Limited history — this customer has 3 prior transactions. Scores use portfolio baselines and lower confidence." |
| No evidence      | "Insufficient evidence to assess this pattern. Missing: device history before 20 Aug."                           |

### Loading states

- Skeletons matching final geometry exactly — no layout shift, ever.
- Metric tiles: shimmer-free grey blocks at the exact value height.
- Tables: 8 skeleton rows at the real row height.
- AI panels: 3 skeleton text lines + a "Analysing 6 sources…" caption in `--text-micro`.
- Never a full-page spinner. Deterministic content renders immediately; only AI slots stream in.

### Error states

| State               | Treatment                                                                                                            |
| ------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `AI_UNAVAILABLE`    | Panel-scoped, `--warning` border: "AI analysis unavailable. Risk scores and signals below are unaffected." + [Retry] |
| `AI_UNGROUNDED`     | "This analysis could not be verified against source records and was withheld." — deliberately blunt                  |
| `AI_RATE_LIMITED`   | "Analysis limit reached. Available again in 42s."                                                                    |
| `VALIDATION_FAILED` | Inline, field-level                                                                                                  |
| `FORBIDDEN`         | "Your role (Viewer) cannot record decisions. Contact a Risk Ops Manager." — states the role and the remedy           |
| `INTERNAL`          | Route-level boundary: "Something failed on our side. Reference: req_8f2a1c." + [Retry]                               |

**Error copy states what happened, what still works, and what to do.** No apologies, no raw codes as the only content, no dead ends.

---

## 18. Motion

| Interaction        | Duration                                      | Easing                     |
| ------------------ | --------------------------------------------- | -------------------------- |
| Hover / focus      | 100ms                                         | `ease-out`                 |
| Dropdown, popover  | 120ms                                         | `ease-out`                 |
| Sheet slide        | 180ms                                         | `cubic-bezier(.2,.8,.2,1)` |
| Dialog             | 150ms fade + 2% scale                         | `ease-out`                 |
| Tab / panel change | 120ms fade                                    | `ease-out`                 |
| Value update       | 200ms colour flash on the changed number only | `ease-out`                 |
| Chart entry        | 150ms fade — **no draw-on animation**         | `ease-out`                 |

Nothing exceeds 200ms. All motion respects `prefers-reduced-motion: reduce` by dropping to instant. **Forbidden:** parallax, bounce, spring overshoot, pulsing "live" indicators, animated gradients, page transitions, and any animation whose purpose is delight rather than state communication.

---

## 19. Responsive Behaviour

Desktop is the design priority; the product is built for 1440–1920px.

| Breakpoint      | Behaviour                                                                                                                                                                           |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **≥1600px**     | Full three-pane investigation; 4-across metric tiles; max content width 1600px                                                                                                      |
| **1280–1599px** | Sidebar collapses to a 56px icon rail; investigation right rail becomes a toggleable overlay                                                                                        |
| **1024–1279px** | Metric tiles 2-across; investigation tabs stack above the entity summary; graph gets its own full-width tab                                                                         |
| **768–1023px**  | Single column; tables switch to a priority-column set (severity, subject, score, exposure, time) with the rest in an expandable row detail — **columns are demoted, never deleted** |
| **<768px**      | Read-only posture: Overview, Alerts, and Case list are usable; investigation and rule editing show "Best viewed on a larger screen" with a link, rather than a broken layout        |

**Rule:** we never hide data to fit a small screen. We reprioritise it, and we say so.

---

## 20. Accessibility

- WCAG AA contrast on all text and on every severity token against its intended background (verified in both themes at implementation).
- Severity always encoded by colour **+ label**, and by icon where space permits — colour-blind operators must lose nothing.
- Every interactive element keyboard-reachable with a visible 2px focus ring.
- Tables navigable by arrow keys; dialogs trap focus and restore it on close.
- All icon-only controls have `aria-label`s; all charts have a text summary or an accessible data table alternative.
- Live regions announce streamed AI completion and decision confirmations.
- `prefers-reduced-motion` honoured throughout.

---

## 21. Implementation Checklist

- [ ] All tokens in §2–§4 defined as CSS variables in `globals.css` for both themes.
- [ ] Tailwind theme maps to those variables — no raw hex in any component.
- [ ] `/kitchen-sink` renders every primitive, badge, risk band, AI container, and state in both themes.
- [ ] Tabular numerals applied to every numeric column.
- [ ] Every AI surface uses a `components/ai/*` container with the eyebrow, left rule, and footer.
- [ ] The decision bar's hard divider is implemented and decision buttons are never auto-focused.
- [ ] Every table has empty, filtered-empty, loading, and error states.
- [ ] Every severity display pairs colour with a text label.
- [ ] Contrast verified in both themes.
- [ ] `prefers-reduced-motion` verified.
- [ ] Layouts checked at 1920, 1440, 1280, and 1024px.
