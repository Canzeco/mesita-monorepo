<!-- GENERATED — scripts/sync-rules.ts mirrors this file from its sibling CLAUDE.md. Edit CLAUDE.md (root: below its END marker) or scripts/rules-quickstart.md — NEVER this file. -->
# supabase — DB · RLS · Edge Functions (the source of truth)

> Read root [`CLAUDE.md`](../CLAUDE.md) first. Package law only. Notion Docs: Atlas, Create · Enrich · Edit, Reservations, Functions, Credits, Tickets, Identity, Social.

- **Run every `supabase` command from this package:** a Supabase config anywhere else links a divergent migration ledger.
- **The EF name is the ACL:** its prefix names its one caller, `<caller>-<thing>-<verb>`, from the closed set `consumer` · `business` · `service` · `admin` · `agent` · `webhook` · `cron` · `internal` · `public` (Rules §2; MESITA-5449 renames). A function calls another only through `_shared/core/internal.ts`. `_shared/guards/ef-caller-acl.test.ts` pins which app calls what.
- **Retiring an EF** = delete its folder, its `[functions.<slug>]` block and every call to it (`ef-config-manifest.test.ts`, `app-ef-calls-exist.test.ts`). `scripts/cleanup-retired-efs.sh` deletes the cloud copy at least 3 days later (`leftover-efs.test.ts`). A rename is a retirement.
- **Repo first (I-5):** schema reaches the cloud only through a merged migration; Supabase's GitHub integration applies it on merge and deploys every `config.toml` function. Never MCP `apply_migration` ahead of the PR: its version stamp makes the merge re-run it. `scripts/deploy.sh` only repairs a failed integration run. Confirm cloud == repo after any cloud change (`get_edge_function`). Once a migration is live, `scripts/regen-types.sh` regenerates the committed types.
- **A new migration is the newest:** its version is later than every one on main, and its file name is the one line of `supabase/migrations.newest` (`deno task migration-versions --base origin/main --write`). Two migration PRs conflict on that line, so the second takes main in, re-timestamps if it is now older, and names itself again (MESITA-5840).
- **RLS:** `profiles` runs as `security_invoker` (pgTAP pins it), so the anon key reads it under RLS. A table with RLS on and no policy is the deliberate EF-only lockdown: adding a policy opens it. Client roles hold nothing on EF-only tables and only SELECT on browse and vocabulary tables.
- **Pinned by pgTAP and `_shared/` tests:** `places.name` has three writers only (`place-name-writes.test.ts`); a table that must survive `admin_reset_database` is a row in `public.admin_reset_preserve`, never an edit to the function; Storage is purged through the Storage API (`storage-purge.test.ts`).
- **The Enricher** is Notion Docs › Create · Enrich · Edit; judge a run by its DB effects, never green beacons.

## contract-drops

A migration drops, renames or tightens only what main's functions no longer use: stop using it in one PR, change the schema once that deploy is live; `deno task contract-drops --base origin/main` checks (MESITA-5427).
