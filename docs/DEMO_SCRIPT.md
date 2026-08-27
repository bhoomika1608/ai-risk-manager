# Demo run sheet

Target: **4 minutes**. Thirteen beats, from `PRD.md` §15.

Every beat has a fallback. The rule for all of them: **if something is not there, say what
is there instead.** Never narrate a screen that isn't on it — the whole pitch is that this
product doesn't make things up, and the demo has to hold to the same standard.

## Before you start

```bash
docker compose up -d db
pnpm db:reset          # deterministic dataset, ~5s
pnpm risk:recompute    # scores, graph, alerts, metrics, ~5s
pnpm ai:warm           # pre-generate the demo path's AI output (skips if AI_ENABLED=false)
pnpm dev
```

Then, immediately before presenting: sign in as `priya@demo.test` and open
`/admin/reset` → **Reset demo state**. That clears any cases, decisions and rule tuning
left over from a rehearsal without touching the dataset.

**Check:** `/overview` shows a composite score, `/alerts` has ~18 alerts, and the top of
the queue includes the shared-device finding on `dev_7f31`.

If `AI_ENABLED=false`, the AI panels show a labelled disabled state. That is a legitimate
demo — the deterministic product is complete without them — and beats 3, 8, 9 and 11 become
"here is what the AI layer adds, switched off right now for this deployment."

---

## The beats

| #   | Time | Screen        | Do                                                                  | Say                                                                                            |
| --- | ---- | ------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 1   | 0:00 | Login         | Sign in as Priya (Risk Ops Manager)                                 | "This is a risk operations console, not a dashboard."                                          |
| 2   | 0:10 | Overview      | Let the composite score and the 7-day trend land                    | "Risk is up. The product's first job is to tell me why."                                       |
| 3   | 0:30 | Overview      | Point at the AI brief's drivers and their evidence chips            | "Every claim here is clickable down to the row that proves it."                                |
| 4   | 0:50 | Transaction   | Click an evidence chip                                              | "Nothing here is generated. That's the record."                                                |
| 5   | 1:05 | Alerts        | Open the top alert                                                  | "Ranked by severity and money at risk, not by time."                                           |
| 6   | 1:25 | Investigation | Signals panel: observed vs. threshold vs. baseline                  | "The AI didn't invent these numbers; the rules engine computed them."                          |
| 7   | 1:50 | Investigation | Graph tab — `dev_7f31` shared by four accounts                      | "Here's the thing a human misses at 09:40 on a Tuesday."                                       |
| 8   | 2:10 | Copilot       | Click the chip _"Is this part of a larger pattern?"_                | "Watch what it actually does." (the tool trace streams)                                        |
| 9   | 2:30 | Copilot       | Read the answer; point at the evidence chips on each claim          | "It ran retrieval over the real data and cited every record."                                  |
| 10  | 2:55 | Case          | **Promote to case** — type a one-line reason                        | "Now it's a case, with the evidence frozen and hashed at this moment."                         |
| 11  | 3:10 | Case          | **Draft a recommendation** — action, rationale, "human must verify" | "It recommends. It does not act. There is no code path that could."                            |
| 12  | 3:30 | Case          | Click **Escalate**, then the labelled confirm; show the audit trail | "A human is accountable, and it's on the record — with the model and the evidence hash."       |
| 13  | 3:45 | Rules         | `/rules` — a rule in English, then a dry-run                        | "Detect, explain, investigate, recommend, decide — and the logic is inspectable, not a model." |

---

## Fallbacks

| If this fails                       | Do this instead                                                                                                                          |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| The AI provider is unreachable      | The panels serve the warmed output with a **Cached** badge. Say so: "that's a real generation from earlier, and the badge tells you so." |
| A generation fails grounding        | The panel says the analysis was withheld. **Use it:** "it refused to show me something it couldn't verify — that's the feature."         |
| The copilot is slow                 | Talk over the tool trace; it is the interesting part. "It's querying the device, then the linked accounts."                              |
| The copilot says insufficient data  | Read it aloud. "It named what's missing instead of guessing. That's the difference between this and a chatbot."                          |
| A case already exists on `dev_7f31` | Open it from `/cases` and skip to beat 11, or reset at `/admin/reset` if there's time.                                                   |
| The dry-run is slow                 | It re-evaluates the rule over the whole window, ~0.5s. If it stalls, show the rule's firing history and false-positive count instead.    |
| Anything is empty                   | `pnpm risk:recompute` rebuilds scores, alerts, anomalies and metrics in about five seconds.                                              |
| You lose the thread entirely        | Go to `/overview` and say the loop out loud: detect, explain, investigate, recommend, decide.                                            |

---

## Questions to expect

**"Is the AI making up those numbers?"**
No — and it structurally cannot. The model names a _metric key_; the server substitutes the
figure from the evidence pack. Any numeral in generated prose that isn't in the pack is a
grounding failure and the claim is dropped. `/rules` shows where every number comes from.

**"What happens if it hallucinates a transaction ID?"**
The claim is dropped before render. If more than half the claims fail, the whole generation
is withheld and the panel says so. There is a test that feeds it fabricated IDs.

**"Could it act on its own?"**
No. There is no outbound call that could move money, and a test scans the entire source
tree to prove it — no function that blocks, refunds, holds, settles or captures anything,
and exactly one module that writes a decision, with `create` only.

**"Is this real Razorpay data?"**
No, all synthetic and labelled as such in the top bar. `src/server/services/ingestion/` is
the seam a real adapter plugs into; nothing downstream changes.

**"How do I know the rule descriptions match the code?"**
They _are_ the code — `/rules` reads name and description from the rule registry, not from
the editable table, so they cannot drift.

**"What if a threshold is wrong?"**
Tune it on `/rules`, with a dry-run first. The change is versioned, needs a written reason,
and does not rewrite historical scores — rescoring is a separate, deliberate action.
