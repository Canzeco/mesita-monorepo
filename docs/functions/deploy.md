# How a function deploys and is retired

A function goes live when its folder and its block in `supabase/supabase/config.toml` reach `main`, and leaves the cloud three days after both are deleted. Nobody deploys by hand: the Supabase GitHub integration deploys, and a workflow deletes.

## config.toml is the manifest

Each function has a `[functions.<name>]` block in `config.toml`, which sets its gateway policy, `verify_jwt`. Most run with `verify_jwt = true`: the gateway refuses a call without a valid Supabase token before the code runs. The ones that must take calls with no Supabase token run with `false` and prove the caller in code: the vendor webhooks, the waiter page's `service-*` functions, `public-calendar-feed-get`, `public-capabilities-get` (nothing to prove), the enricher's write functions, and the `consumer-*` reads an anonymous visitor makes. `_shared/guards/ef-config-manifest.test.ts` requires the folders and the blocks to name the same functions, each once, so no function ships on the CLI's silent default.

## Reaching the cloud

On every push to `main`, the Supabase GitHub integration applies new migrations and deploys every function declared in `config.toml`. Deploying only adds. A function's version number counts redeploys, not changes: a push redeploys every function that bundles supabase-js.

The integration's own check stays green when Supabase's API fails under it, so `.github/workflows/supabase-deploy.yml` proves each push. Its `deploy proof` job reads the cloud and turns the commit red when, 25 minutes after the push, a declared function is not ACTIVE, a function the push changed was not redeployed after it, or a migration it owes (the newest at the push, and each one the push added) is not in the cloud's ledger. It judges against `main` as it is at that moment: what a later commit removed is not owed. Verify a deploy by the cloud's state (`get_edge_function`), never by a green check.

## Leaving the cloud

Retiring a function is: delete its folder, its `config.toml` block and every call to it (`app-ef-calls-exist.test.ts` fails while an app still names it). A rename is a retirement plus a new function.

The same workflow then deletes the cloud copy. It runs after every merge that touches functions, daily, and on demand; `supabase/scripts/cleanup-retired-efs.sh` decides:

- **Three days first.** A slug is deleted only once the commit that removed its folder is at least 72 hours old, read from a fresh fetch of `origin/main`. That is the rollback window: reverting the deletion finds the function still deployed.
- **A floor.** The run refuses when `origin/main` holds fewer than 30 function folders, so a moved or empty tree never reads as "everything is retired".
- **A cap.** A run deletes at most 5, the ones whose folders left `main` first, and leaves the rest for the next run. Dispatching the workflow with `max_delete` clears a backlog in one run; `dry_run` prints what qualifies.
- **The keep list.** A retired slug that something outside the current code still calls (an old phone build, a guest's calendar subscription) is listed in `supabase/scripts/retired-efs-keep.txt` with its caller. The cleanup never deletes a listed slug, and deletes it on the run after it comes off the list. A kept slug runs its old bundle with its old guards, so one that could spend money without today's limits leaves the list as soon as its logs show no real caller. The list is empty today: the functions kept for phone builds 11, 14 and 15 left it on 2026-12-26, after seven days without a call from a phone.
- **Deletes are checked.** A delete can answer "Deleted", take the function offline and still leave it in the list. So the script lists again after its deletes, deletes a survivor once more, and fails the run on one that survives that.
- **Never deployed by a merge.** A cloud slug whose folder never existed on `main` is reported, never deleted.

`_shared/guards/leftover-efs.test.ts` runs the real script against throwaway repos and a fake CLI to pin each of these checks.

## The weekly audit

`scripts/pipeline-audit.ts` (the weekly `pipeline-audit.yml`) reports `PA-EF-DRIFT` for a retired slug still deployed four days after its folder left `main`, a slug deployed that `main` never had, a folder on `main` that is not deployed, and a recent merge whose bundle never reached the cloud. A kept slug is a note, never a finding.

## Schema drift

The ledger says which migrations ran, not whether somebody changed the cloud by hand since. `supabase/scripts/schema-fingerprint.sql` prints the schema as a list, one row per object with its definition: columns, constraints, indexes, functions, triggers, policies, views, enums, grants, cron jobs, publications and buckets. The `pgTAP` job runs it on the database it builds from the migrations and keeps the rows as the `schema-fingerprint` artifact. Run the same file on the cloud from `supabase/` (`supabase db query --linked -f scripts/schema-fingerprint.sql -o json`), and `deno task schema-drift <artifact> <cloud rows>` prints every object only one side has and every definition that differs. The query reads catalogs only.

Environments and rollback in general are in [Operations](../operations/README.md).
