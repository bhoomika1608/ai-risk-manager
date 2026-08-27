# Setup prompt for a coding agent

Paste the block below into Codex (or any coding agent) on the Windows machine, replacing
`<FOLDER>` with the absolute path to the unzipped project — the folder that contains
`package.json`.

---

```
You are setting up an existing Next.js + Postgres project on this Windows machine.
The project is already written. Do not modify application code, tests, or configuration
except where a step below explicitly tells you to. Your job is installation and
verification, not development.

PROJECT FOLDER: <FOLDER>

Work in PowerShell. Run every command from PROJECT FOLDER. After each step, check the
stated expectation before moving on. If a step fails, consult TROUBLESHOOTING at the
bottom before improvising — most failures have one known cause.

STEP 0 — Preconditions
  node --version      # must be 22.6.0 or newer
  pnpm --version      # any recent version
  docker --version    # Docker Desktop must be running, WSL 2 backend
If Node is older than 22.6, stop and tell me. The maintenance scripts use --env-file and
Node's native TypeScript support; neither exists in older versions.
If pnpm is missing: npm install -g pnpm
If Docker is missing or not running, stop and tell me. Postgres runs in Docker; there is
no other supported way to get a database.

STEP 1 — Confirm you have the whole project, not a partial copy
  Test-Path package.json, prisma\schema.prisma, docker-compose.yml, .env.example
All four must be True.
If node_modules or .next already exist, DELETE BOTH before continuing:
  Remove-Item -Recurse -Force node_modules, .next -ErrorAction SilentlyContinue
They may have been copied from a Mac and contain platform-specific compiled binaries.
Reusing them causes a confusing native-module error at sign-in, not an install error.

STEP 2 — Install dependencies
  pnpm install
If pnpm reports "ignored build scripts", run: pnpm approve-builds
Then approve argon2 and @prisma/client and run pnpm install again.
Expect: node_modules exists, and node_modules\.prisma\client contains schema.prisma.
If that directory is missing, run: pnpm db:generate

STEP 3 — Environment file (already provided — do not overwrite it)
A working .env ships with this project, already configured with a database URL, an auth
secret, and a Gemini API key. You do not need to create one.

Verify it is there and complete:
  Test-Path .env
  Select-String -Path .env -Pattern '^AI_ENABLED|^AI_PROVIDER|^AI_MODEL'
Expect AI_ENABLED="true", AI_PROVIDER="gemini", and two gemini-* model names.

DO NOT run `Copy-Item .env.example .env`. That would overwrite the working file and wipe
the API key, and the failure would not appear until the first AI panel is opened.
DO NOT print the contents of .env, and do not paste the key into any chat, log, commit or
archive. If .env is missing, stop and tell me — do not reconstruct it.

STEP 4 — Start Postgres
  docker compose up -d db
  docker compose ps
Expect: the db service is running. Wait until its health check passes (about 5 seconds)
before the next step.

STEP 5 — Create the schema
  pnpm db:migrate
Expect: migrations apply with no error. If it asks to create the database, allow it.

STEP 6 — Generate and load the dataset
  pnpm db:seed
Expect: about 5 seconds, and a summary naming roughly 1,200 customers, 900 devices and
25,000 transactions. This is synthetic data generated locally. Nothing is downloaded and
no external service is called.

STEP 7 — Score it
  pnpm risk:recompute
Expect: about 5 seconds, and a summary reporting signals written, alerts generated,
anomalies detected and portfolio metric buckets materialised. Alerts should be roughly 18,
not thousands and not zero.

STEP 8 — Verify before starting the server
  pnpm typecheck
  pnpm lint
  pnpm test
Expect: typecheck and lint silent, and 260 unit tests passing. These need no database and
never call the model — the provider is stubbed throughout.
Then:
  pnpm test:integration
Expect: about 157 passing. These read the database you just seeded. They also stub the
provider, so they cost nothing.
If typecheck, lint, or the unit tests fail, STOP and report the exact output. Do not
attempt to fix application code — a failure here means the environment is wrong, not the
project.

STEP 8a — Confirm the AI layer actually works
  pnpm dev
Leave it running, and in a second PowerShell window from the same folder:
  curl.exe -s -o NUL -w "%{http_code}" http://localhost:3000/api/health
Expect 200. Then sign in through the browser (STEP 9) and open /overview. The AI risk
brief should generate within about 15 seconds and show a model name and a confidence
meter in its footer.
If the panel instead says "AI analysis is switched off", .env is wrong — AI_ENABLED must
be the string "true" and GEMINI_API_KEY must be set. Restart the dev server after any
.env change; it is read once at boot.
If the panel shows an error state, report the exact wording. "This analysis could not be
verified against source records and was withheld" is NOT a failure — it means the model
produced a claim that did not check out and the product correctly refused to show it.

STEP 8b — Warm the cache (optional but recommended before a demo)
  pnpm ai:warm
Expect: a list of generations, each "ok" or "withheld". Withheld entries are a correct
outcome, not an error. This pre-generates the demo path so that if the network drops
mid-demo the panels serve genuinely-generated cached output behind a "Cached" badge.
This costs a small number of API calls. Run it once, not in a loop.

STEP 9 — Run it
  pnpm dev
Expect: ready on http://localhost:3000.
Open that URL and sign in:
  Email:    priya@demo.test
  Password: demo-analyst-2026
Expect: an Executive overview page with a composite risk score, a trend line, and a list
of alerts. Confirm these pages also load: /alerts, /cases, /rules, /trends, /anomalies.

STEP 10 — Report back
Tell me: the Node and pnpm versions, whether every step passed, the unit and integration
test counts, whether the AI brief generated on /overview, and the model name shown in its
footer. If anything deviated from the expectations above, quote the actual output rather
than summarising it. Never quote the API key.

TROUBLESHOOTING
  Sign-in fails for EVERY account, or pages error after working earlier
      Check the database first — this is the most common cause and it is not a password
      problem:
        curl.exe -s -o NUL -w "%{http_code}" http://localhost:3000/api/health
      200 = database fine, so the credentials really are wrong.
      503 = Postgres is down. Start Docker Desktop, then: docker compose up -d db
      no response = the dev server is not running.
      If health is 200 and every account still fails, the database was never seeded:
      pnpm db:seed
  The 3D network panel is missing or blank
      It needs WebGL. If the machine or a remote-desktop session has no GPU acceleration
      the component renders nothing and every other part of the page is unaffected — that
      is by design, not a failure. Report it and carry on.
  "Invalid environment configuration" on boot
      .env is missing or incomplete. The error names the exact variable. Tell me which one;
      do not invent a value.
  "Cannot find module '.prisma/client'"
      pnpm db:generate
  "P1001: Can't reach database server"
      Postgres is not up or not healthy yet. docker compose up -d db, wait, retry.
  "Port 5432 is already allocated"
      Another Postgres is running. Stop it, or change the host port in docker-compose.yml
      and update DATABASE_URL in .env to match.
  Port 3000 in use
      pnpm dev --port 3001, and set AUTH_URL in .env to http://localhost:3001
  Sign-in fails for every account
      The users were never seeded. Redo STEP 6.
  Pages load but every figure is zero
      The dataset was never scored. Redo STEP 7.
  Native module / argon2 errors
      node_modules came from another machine. Redo STEP 1 and STEP 2.
  AI panel says "switched off" although .env looks right
      The dev server reads .env once at boot. Stop it and start it again.
  Boot fails with 'AI_MODEL_SYNTHESIS is "claude-opus-5", which is not a gemini model'
      Exactly what it says: set both AI_MODEL_* names to gemini-* values in .env.
  AI panel shows "AI analysis is switched off for this deployment" from the API (503)
      AI_ENABLED is not the literal string "true", or GEMINI_API_KEY is empty.
  Provider returns 404 for the model
      The model name is wrong or not available to this key. Try gemini-2.5-flash for both
      tiers and report the exact message.
  Provider returns 429 / the AI panel shows an error after working earlier
      Free-tier quota is **20 requests per model per day**. It is a daily budget, not a
      per-minute one — the "retry in 30s" in the error body is misleading and waiting will
      not help. One copilot question spends six to eight of them.
      The fix is to switch that tier to another gemini-* model, which has its own budget.
      List what this key can use:
        curl.exe -s "https://generativelanguage.googleapis.com/v1beta/models" -H "x-goog-api-key: <key>"
      Then set AI_MODEL_SYNTHESIS or AI_MODEL_COPILOT in .env to a different gemini-*-flash
      and restart the server. Tell me which one you switched to.
      Do not retry in a loop, and do not raise RATE_LIMIT_AI_PER_MIN; that limit protects
      the quota rather than causing the error.
  Provider returns 404 mentioning a model
      Either the model name is wrong, or it is retired for new keys. List what this key can
      actually use:
        curl -s "https://generativelanguage.googleapis.com/v1beta/models" -H "x-goog-api-key: <key>"
      Pick a gemini-*-flash from the result and report which one you chose.
  AI panel shows an authentication or credit error from the provider
      The key is wrong, revoked, or the account has no credit. Report the wording to me.
      Do not retry in a loop; each attempt costs money.
  AI panel says the analysis was withheld
      Not a failure. The model made a claim that could not be verified against the records,
      so the product refused to render it. Regenerating is fine.
  pnpm test:e2e reports failures in ai.spec.ts
      That suite branches on AI_ENABLED and needs the dev server running with the same
      value. Make sure .env says "true" and the server was restarted after the change.
  Prettier reports every file as badly formatted
      Line endings were rewritten to CRLF on checkout. Run:
        git config core.autocrlf false
      then re-clone or re-unzip. The repo pins LF via .gitattributes.

WHAT NOT TO DO
  Do not edit source files, tests, or configuration to make a step pass.
  Do not print, log, echo, or paste the API key anywhere. It is already in .env.
  Do not overwrite .env from .env.example — the key would be lost.
  Do not commit .env, and do not include it in any archive you create.
  Do not retry a failing model call in a loop. Every attempt costs money.
  Do not raise RATE_LIMIT_AI_PER_MIN or AI_MAX_CONTEXT_TOKENS to "make it work".
  Do not run pnpm db:reset unless I ask; it destroys the seeded database.
  Do not copy node_modules or .next from any other machine.
```

---

## What the agent is installing

A risk operations console for payment merchants: a deterministic rules engine over 25,000
synthetic payments, an investigation workspace, cases with immutable evidence bundles and
human-recorded decisions, and a rules governance page with a dry-run.

All payment data is synthetic and generated locally. There are no real payment
credentials and no card numbers at any point.

**With AI enabled**, the only outbound calls are to the Anthropic API, and only from the
server — the key never reaches the browser. What is sent is an evidence pack: masked
emails, record identifiers and computed figures. Never a raw email address, an IP, or a
card fingerprint.

Generations are cached on a hash of the evidence they were built from, so the same
question does not get billed twice and a stale answer cannot outlive the numbers it
describes. Cost is bounded further by a rate limit of 20 AI requests per minute per user
and a hard 12,000-token context cap.

Every AI claim is validated against the underlying records before it renders; unverifiable
claims are dropped and, past a threshold, the whole generation is withheld rather than
softened.
