# Where Mesita runs

Mesita has one environment, production, and it lives in Oregon: one Supabase project for the database, Auth, Storage and Edge Functions; six Vercel projects for the web apps, all rendering in Portland; one Render workflow for the Enricher; and Expo (EAS) for the phone app. This page says what runs where, how each piece deploys, what each web app reads from its environment, and how health is watched.

## Only production

There is no staging copy of anything. Every merge to `main` is a production release, so work that is not ready ships dark behind a feature flag ([Feature flags](feature-flags.md)).

## Supabase

One project, `Mesita` (ref `yjalywfzdelacdzccpgb`), in `us-west-2` (Oregon). It holds Postgres, Auth, Storage and every Edge Function. The repo is its source of truth: `supabase/supabase/migrations/` for the schema and `supabase/supabase/functions/` for the functions, each declared in `supabase/supabase/config.toml`.

- **Deploys.** Supabase's GitHub integration is the one deployer. On every push to `main` it applies new migrations and deploys every function declared in `config.toml`, a few minutes after the merge. The `supabase deploy` workflow (`.github/workflows/supabase-deploy.yml`) does the rest: it proves each push deployed (every declared function ACTIVE, every changed function redeployed after the push, and the newest migration plus each one the push added present in the cloud's ledger, `supabase_migrations.schema_migrations`; red after 25 minutes otherwise), and it deletes cloud functions whose folder is gone from `main`, three days after the deletion. How a function reaches the cloud is in [Functions](../functions/deploy.md).
- **Auth settings.** Those that are not secret live in `supabase/supabase/auth-settings.json`, and a merge that changes the file writes them to production ([Auth settings](auth-settings.md)). Secrets stay in the Supabase dashboard. `config.toml [auth]` only configures the local stack, and `supabase config push` is never run against production. Sign-in itself is in [Sign-in](../sign-in/README.md).
- **Storage.** The product writes three buckets: `place-images` for place photos, `consumer-avatars` for guests' photos and `business-avatars` for the photos people show in Mesita Business (MESITA-7576). How photos are sized and stored is in [Places](../places/gallery-and-photos.md).

## Vercel

One project per web app in team canzeco, all on `Canzeco/mesita-monorepo`:

| Project | Root directory | Domain |
| --- | --- | --- |
| `mesita-web-landing` | `apps/web-landing` | mesita.ai, and rewards.mesita.ai, which only [forwards](../guest-web/links.md#the-old-host-rewardsmesitaai) and must stay for good |
| `mesita-web-business` | `apps/web-business` | business.mesita.ai |
| `mesita-web-admin` | `apps/web-admin` | admin.mesita.ai |
| `mesita-web-service` | `apps/web-service` | service.mesita.ai (the waiter's page) |
| `mesita-web-go` | `apps/web-go` | go.mesita.ai ([Mesita Go](../future/mesita-go.md)) |
| `mesita-web-consumer` | `apps/mobile` | app.mesita.ai (the guest app in a browser, static files: no region and no env values; it reads `consumer/eas.json`'s public ones, [Mesita on the web](../mobile-app/web.md)) |

Each app's `vercel.json` sets:

- **`regions: ["pdx1"]`**: every app renders in Portland, next to the database.
- **Only `main` builds** (`git.deploymentEnabled`: `main` true, `**` false). There are no PR previews. To bring them back, delete the `"**": false` line in each `vercel.json`.
- **An `ignoreCommand`** that skips the build only when the app's folder and `packages/place-profile` did not change since the project's last deployed commit (`git diff --quiet $VERCEL_GIT_PREVIOUS_SHA HEAD -- …`). The admin app also watches `assets/i18n` and `assets/brand`. No previous commit, or one missing from the clone, builds. Because the diff runs from the last deployed commit, a change in an earlier commit of a batch still builds.

Each app pins Node and pnpm in its `package.json` (`engines.node`, `packageManager` `pnpm@11.1.2`), which override the project's Node setting; `.nvmrc` is ignored by Vercel. After a merge, the deploy is verified READY on `main`.

### What each web app reads

Set per Vercel project:

- **The five Next.js apps:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- **Landing:** `NEXT_PUBLIC_GMP_KEY`, the Google Maps browser key, restricted by HTTP referrer.
- **Go:** `GO_SERVER_SECRET`, server only: proves Go's server to the functions, with the same value in Supabase's `GO_SERVER_SECRETS` ([How a function opens](../functions/doors.md#mesita-gos-server)). Unset, Go sells nothing.
- **Admin and business:** `NEXT_PUBLIC_SITE_URL`.
- **Admin:** `NEXT_PUBLIC_BUSINESS_URL`, optional, for its links into Business (`lib/business-url.ts`; falls back to the production Business URL).
- **Landing only:**
  - `GUEST_WEB`, a server-only switch: `on` shows the browse-only guest web ([Guest web](../guest-web/overview.md)).
  - `NEXT_PUBLIC_BUSINESS_URL`, optional, for Claim links (`place-links.ts`; falls back to the production Business URL).
  - `APPLE_TEAM_ID` and `ANDROID_CERT_SHA256`, public values for the app-link association files, set on production; unset, each file answers 404 ([Guest web links](../guest-web/links.md)). `ANDROID_WALLET_CERT_SHA256` is the same for Mesita Wallet, unset until it has a signed Android build.
  - `NEXT_PUBLIC_APP_STORE_URL` and `NEXT_PUBLIC_PLAY_STORE_URL`, optional (`lib/app-stores.ts`); each counts only over `https` on its store's host, and unset, a store button on the Mesita page says Coming soon. `NEXT_PUBLIC_BUSINESS_APP_STORE_URL` and `NEXT_PUBLIC_BUSINESS_PLAY_STORE_URL` are the same for the Business app's listing. web-business reads the same two (`lib/business-app-stores.ts`) for its pink banner's store buttons; unset, as while that app is paused, there is no banner (MESITA-8132).

`NEXT_PUBLIC_BUILD_SHA` is not set in Vercel: Business's `next.config.ts` bakes it from the build's commit.

## Render

One Render Workflow, `mesita-monorepo`, root `render/`, in Oregon: the Enricher, which fills place profiles ([Enrichment](../enrichment/README.md)). It is its own npm install root on Node 22. It deploys on every push to `main` that changes `render/`; each deploy is a version named by its commit's short sha, and the `render` CI workflow gates the PR. Render's own settings are what it runs (build `npm install`, start `npm start`): the repo holds no `render.yaml`, because the one it had named another workflow and no Blueprint ever read it (MESITA-7668). Edge Functions start runs through Render's API with the secret `RENDER_KEY`; the workflow writes back through the `internal-enricher-*` functions with `ENRICH_WRITE_KEY`.

## Expo (EAS)

The phone app, `apps/mobile`, has its build profiles in `eas.json` and reaches iPhones through TestFlight. It is built on Pato's Mac (`eas build --local`), never in Expo's cloud, and nothing is built, updated or submitted unless he asks; the `mobile` CI workflow checks everything that can be proven without a device. Variants, channels and releases are in [Mobile app](../mobile-app/environments-builds-release.md).

## The ElevenLabs agents

The voice agents' configuration is code in `supabase/supabase/functions/_shared/reservations/reservationist/`, mirrored into `elevenlabs/`. A merge that changes it starts `.github/workflows/agents-deploy.yml`, which waits for Supabase to deploy the sync function, then pushes the agents. See [Voice agent](../voice-agent/README.md).

## Watching health

- **`deploy-watch.yml`**, on a 15 minute cron that GitHub runs every few hours: reads the Postgres and Edge Function logs since its last successful run (at least 90 minutes, at most 24 hours) for a missing column, table or function (42703, 42P01, 42883). A new one opens a GitHub issue labelled `deploy-watch`, fails the run (which GitHub emails) and, with `LINEAR_API_KEY`, files an Urgent Linear issue.
- **`pipeline-audit.yml`**, weekly (Mondays), runs `deno task pipeline-audit`, which sweeps what no PR sees. Among its checks:
  - the cloud `catalog_membership` (`slug`) against the code's Google types: an empty table (`PA-MEMBERSHIP-DRIFT:empty`), an allowed type with no row (`PA-MEMBERSHIP-DRIFT:count`), or a row for a type the category gate refuses (`PA-MEMBERSHIP-DRIFT:gate`);
  - every SECURITY DEFINER function in `public` or `internal` pins `search_path` with `pg_catalog` first and `pg_temp` last (`PA-SEARCH-PATH:form`). Without `pg_temp` named, Postgres searches it first, so a caller's temp table could shadow a real one. Write `set search_path = pg_catalog, public, pg_temp` (other schemas such as `vault` go between). A new function carries that line from its first migration; one that shipped with `search_path = public` is fixed in place by `alter function ... set search_path = pg_catalog, public, pg_temp`, body untouched (MESITA-6412, MESITA-6824).
  - each Vercel project's newest app commit on `main` was built (`PA-VERCEL-DRIFT`). It reads the commit statuses the Vercel GitHub app writes on `main`, with `gh` and no secret: "Deployment has completed" on that commit or a later one is live; "Canceled by Ignored Build Step" built nothing.

  A check that could not run (`PA-UNKNOWN`) fails the run.
- **`deno task main-health`**, by hand, from any checkout: is `main` healthy and fully deployed, one line a target. Edge functions (the newest `deploy proof` job), migrations (main's newest version in the ledger), Vercel (the statuses above), Render (the newest version is named for main's newest `render/` commit), ElevenLabs (the last `agents-deploy` run) and alerts (open `deploy-watch` issues). Each line says `ok`, `wait` (under an hour old, or still running), `FAIL` or `unknown: <why>`. It needs only `gh`; the migrations line also wants the Supabase CLI signed in, and the Render line `RENDER_API_KEY`, since Render writes nothing to GitHub. Without them that line is `unknown` and fails nothing. Exit 1 only on a `FAIL`. It reads; it writes nothing.
- **The doctor skill**, weekly and read-only, audits what the workflow cannot reach and files findings as Linear issues.
- Vercel analytics exist. Nothing pages a human.

## Backup

Point-in-time recovery cannot be confirmed from the repo, no restore has ever been rehearsed, and running one on production needs Pato.

## Off-limits

Music OnApp (`Canzeco/musiconapp-*`) is a separate product; nothing of it lives here.
