# Rollback

There is only production, so every deploy has a known way back. Six things can be rolled back, each its own way: a feature behind a flag, the web apps on Vercel, Edge Functions, migrations, the Enricher on Render, and the ElevenLabs agents. Each recipe below says what to do, who can do it, what it does not undo, and how to check it.

## Two rules for all six

- **`main` is the record.** A stopgap (a Vercel rollback, a Render redeploy, a flag switched off) is always followed by a revert PR, opened under an issue with `gh pr revert <number>` and merged through the same required checks. Otherwise the next merge ships the bad change again.
- **A rollback moves code, never data or money.** Rows already written, messages already sent and money already moved stay as they are. Money goes back only by a refund, and a refund is never a rollback ([Disputes and refunds](../disputes-and-refunds/README.md)).

## A feature behind a flag: the flag first

Switch the flag off with a migration that sets its key to false in `app_config.feature_flags` ([Feature flags](feature-flags.md)); it ships like any PR, and the server reads the flag off at the next request after the migration applies. Then decide whether a revert is needed at all.

For a money path, the rollback is the flag, not a deploy. A new money path ships behind a flag, and switching it off stops new money from moving. Pause buying on the admin console's money card (`/payments`, `buying_paused`) stops every voucher sale at once.

- **Who.** Pause buying: only Pato, because the console is behind his sign-in. The flag migration or the revert PR: an agent.
- **Does not undo.** Anything done while the flag was on. Charges, credits and payouts already made are corrected one by one as refunds.
- **Check.** The surface the flag gates is gone.

## Vercel (the five web apps)

Projects `mesita-web-admin`, `mesita-web-business`, `mesita-web-landing`, `mesita-web-service`, `mesita-web-rewards`, `mesita-web-go` and `mesita-web-consumer`, team canzeco. Each builds `main` when its files changed ([Where Mesita runs](environment.md)).

1. **Stopgap**, in seconds and with no rebuild: Instant Rollback to the previous READY production deployment. In the dashboard: the project's Production Deployment tile, Instant Rollback. From a terminal: `vercel rollback`. Through the Vercel MCP: `request_rollback`.
2. **Open and merge the revert PR.** Its build goes READY but does **not** go live: after an Instant Rollback, Vercel stops assigning the production domains to new builds of `main`.
3. **Promote the revert's deployment** (dashboard: Manage on the Production Deployment tile; `vercel promote <deployment>`; MCP `request_promote`). That puts it live and turns automatic assignment back on. Until this step, every later merge builds and stays dark.

When the fault can wait for a build, skip the stopgap: the revert PR alone redeploys, and steps 1 and 3 do not apply.

- **Who.** An agent through the Vercel MCP, or Pato in the dashboard. The stopgap is itself undone by a promote.
- **Does not undo.** Edge Functions and schema (a web rollback leaves the backend on the new code, so a merge that changed both needs the revert PR); environment variables changed in project settings; anything a page already wrote through an Edge Function.
- **Check.** The project's production deployment is the chosen one and READY, and the live domain behaves as before. After step 3, the production deployment's commit is the revert's merge on `main`.

## Edge Functions

A revert PR; there is no stopgap. Supabase's GitHub integration redeploys every function declared in `supabase/supabase/config.toml` a few minutes after the merge. Nothing is deployed by hand from a branch. If the integration run itself fails, `supabase/scripts/deploy.sh`, run from `supabase/` on `main`, is the repair.

- **Who.** Any agent.
- **Does not undo.** Rows the bad function wrote, texts and calls it made, Stripe objects it created; secrets, which are not part of a deploy.
- **Check.** The `supabase deploy` workflow's `deploy proof` job is green for the revert's push (`deno task main-health` prints it with the other targets). Or, from the repo root, `deno task pipeline-audit --ef-deploy <the revert's merge sha>` lists each function that commit changed with its cloud version and whether it redeployed after the merge, and exits 0 when all did (it needs the Supabase CLI signed in). Or `get_edge_function` through the Supabase MCP.

## Migrations

Never rolled back by hand: no down migration, no edit to a shipped file, no SQL typed into the dashboard, no `migration repair --status reverted`. Schema only moves forward, so a forward migration is how a migration is reversed.

- **Additive first.** A bad additive migration is followed by a new forward migration, with a later timestamp, that corrects it.
- **A revert keeps the migration file.** A revert PR for a merge that carried a migration keeps that file: the cloud has applied it, and the integration stops when the cloud holds a version `main` has no file for. The code goes back; the schema is corrected by a forward migration in the same PR.
- **Destructive steps last.** A drop, a rename or a tighter constraint ships only after the code that stopped using it is live. The contract-drops step of `.github/workflows/supabase.yml` refuses it otherwise; `deno task contract-drops --base origin/main`, from `supabase/`, runs the same check.

- **Who.** Any agent, by PR.
- **Does not undo.** Data a destructive migration removed and rows a backfill rewrote. Those come back only from a backup, which only Pato can run and which has never been rehearsed ([Where Mesita runs](environment.md#backup)).
- **Check.** The forward migration is the newest version in the cloud (`list_migrations` through the Supabase MCP), `supabase` CI is green on `main`, and `deploy-watch.yml` opens no issue for a missing column, table or function. GitHub runs it only every few hours, so start it now with `gh workflow run deploy-watch.yml` and read that run.

## Render (the Enricher's workflow)

One Render Workflow, `mesita-monorepo`, root `render/`. It deploys on every push to `main` that changes `render/`, and each deploy is a version named by its commit's short sha.

1. **Stopgap.** Deploy the last good commit as a new version, through the Render MCP (`create_workflow_version` with `commit`) or from the workflow's page in the Render dashboard. Runs that start after the version is ready use it.
2. **Open and merge the revert PR** before any other change under `render/`: automatic deploys stay on, so the next such commit deploys the head of `main` again.

- **Who.** An agent through the Render MCP, or Pato in the dashboard.
- **Does not undo.** What the bad version already wrote onto place profiles (run Enrich again on those places after the fix), and what it spent at OpenAI, Perplexity, Apify and Firecrawl.
- **Check.** `list_workflow_versions` shows the newest version named for the good commit with status `ready`, and the next enrichment run finishes clean in Admin's logs.

## ElevenLabs agents

A revert PR; there is no stopgap, and an edit in the ElevenLabs console is overwritten by the next deploy. The agents' source is `supabase/supabase/functions/_shared/reservations/reservationist/`, with its generated mirror in `elevenlabs/`, and a revert restores both. The merge starts `.github/workflows/agents-deploy.yml`, which waits for Supabase to deploy the sync function, pushes the agents with `supabase/scripts/sync-agents.sh` and reads them back; the job fails if they are not in sync. Simulated calls cost credits, so the revert's commit message names an `Agent-tests: <label>` line only for the call that proves the fix, or none.

- **Who.** Any agent.
- **Does not undo.** Calls already placed, what a place was told on them, the reservation records they left, credits spent.
- **Check.** The newest `agents deploy` run on `main` is green (`gh run list -w "agents deploy" --branch main -L 1`). `gh workflow run agents-deploy.yml` runs the sync again by hand.

## The phone app

Not one of the six: the phone app is built and shipped through EAS, not on every merge. How releases and updates work is in [Mobile app](../mobile-app/environments-builds-release.md).
