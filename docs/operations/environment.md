# E. Environment

## Vercel

Four projects, one per web app, on `Canzeco/mesita-monorepo`, with Root Directory `apps/web-admin`, `apps/web-business`, `apps/web-landing` or `apps/web-service`. Each deploys from `main` and skips a build only when its folder did not change since the project's last deployed commit (`git diff --quiet $VERCEL_GIT_PREVIOUS_SHA HEAD -- <paths>`), so a change in an earlier commit of a batch still builds. No previous commit, or one missing from the clone, builds. Every app also rebuilds when `packages/place-profile` changes, because the place screen is that one module.

Env vars are set per project:

- All four read `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- The landing and admin read `NEXT_PUBLIC_GMP_KEY`, the Maps browser key restricted by HTTP referrer.
- The landing reads the server-only switch `GUEST_WEB` (`on` shows the guest web, [C](../guest-web/overview.md)), the optional `NEXT_PUBLIC_BUSINESS_URL` for its Claim links (`place-links.ts`, falling back to the production Business URL), and two public, non-secret server values for the app's association files, `APPLE_TEAM_ID` and `ANDROID_CERT_SHA256` (unset, each file answers 404; [C1.3](../guest-web/links.md)).
- The landing reads two optional store addresses, `NEXT_PUBLIC_APP_STORE_URL` and `NEXT_PUBLIC_PLAY_STORE_URL` (`lib/app-stores.ts`; each counts only if `https` on its store's host; unset, `/app` says Soon; MESITA-6620).
- Admin and business read `NEXT_PUBLIC_SITE_URL`.

## Sign-in

One `auth.users` pool, two doors: guests by phone code (`consumer-phone-signin` stamps the role), operators by Google, checked against `super_admins`. Hosted auth settings live in the Supabase dashboard; `config.toml [auth]` only configures the local stack.

The code comes by SMS only; there is no call path. Auth's Send SMS hook (`webhook-auth-sms-send`, signed with `SEND_SMS_HOOK_SECRET`, switched on in the dashboard's auth hooks) texts the code to `sms.phone`, the number Auth names in the hook body: the account's on a sign-in, the new one on a phone being added or changed (`user.new_phone`). Hook errors answer 200 with `{ error: { http_code, message } }`, the only shape Auth reads. Test OTP numbers (a dashboard setting) skip the hook, so they get no SMS.

To check the SMS pipe without secrets, `POST /auth/v1/otp` with `+10000000000`: Twilio error 21211 means it works; 20003 means the credentials are wrong or the account is suspended ("status 4 is not active": the balance hit \$0; recharge it).

## Twilio

SMS sign-in codes go out from the Send SMS hook through one Messaging Service on +1 628 278 4122 (if that number dies, nobody signs in). The Reservations Agent dials places and guests from one line, +1 628 296 0710, and answers it; that line's webhooks belong to ElevenLabs (📞 Reservations). `supabase/integrations/twilio/numbers.json` is the list of numbers; releasing one cannot be undone.

## Storage

Two buckets: `place-images` for places and `consumer-avatars` for guests (each guest writes only their own folder, `<uid>/…`). There is no menu bucket: a menu is a Google Drive / Docs link or another https link ([field rules](../atlas/field-rules.md)). Every photo sits next to three WebP sizes, `@160.webp` · `@640.webp` · `@1280.webp`, made once when it is saved; screens load the size they draw. Image transformations are on (a paid Supabase feature, billed per original past the free allowance).

## Where things run

One Supabase project (`Mesita`, ref `yjalywfzdelacdzccpgb`) in Oregon (`us-west-2`), Edge Functions included. Every web app's `vercel.json` names `"regions": ["pdx1"]`, so all four render in Vercel's Portland region, next to the database. There is no staging copy (Rules I-5).

## Backup and monitoring

Point-in-time recovery cannot be confirmed from the repo, no restore has ever been rehearsed, and running one on production needs Pato. Vercel analytics exist; nothing pages a human.

The weekly doctor skill and the weekly `pipeline-audit.yml` sweep check health. The sweep also:

- reads the cloud `catalog_membership` (`slug, enabled`) and fails on an empty table (`PA-MEMBERSHIP-DRIFT:empty`), no enabled row (`PA-MEMBERSHIP-DRIFT:none-enabled`), or a row set that does not match the code's Google types in `GOOGLE_TYPE_SUPER` (`PA-MEMBERSHIP-DRIFT:count`). It does not compare families.
- fails when a SECURITY DEFINER function in `public` or `internal` does not pin `search_path` with `pg_catalog` first and `pg_temp` last (`PA-SEARCH-PATH:form`). Without `pg_temp` named, Postgres searches it first, so a caller's temp table could shadow a real one inside the function. Write `set search_path = pg_catalog, public, pg_temp` (other schemas such as `vault` go between).

## Off-limits

Music OnApp (`Canzeco/musiconapp-*`) is a separate product; nothing of it lives here.
