# The caller registry

The one inventory Functions keeps, because a prefix is an ACL and a retired one must never come back. The set is closed (📜 [Rules §2](../../rules/README.md), MESITA-5447) and `CALLERS` in `supabase/supabase/functions/_shared/guards/ef-caller-acl.test.ts` holds it; every live function on `main` sits under one of its nine callers:

- `consumer` — a guest: the phone app (`apps/mobile`), and the guest web in `apps/web-landing` (MESITA-6431). The web reads anonymously with the publishable key and writes only the two anonymous counters the gate passes, a place view and a share open (MESITA-6454), except for Add a place: there the guest signs in with the phone app's SMS code and the web sends that session to the phone's own add-place calls, `consumer-phone-signin`, `consumer-places-suggest`, `consumer-place-create-get`, `consumer-place-create-start` and `consumer-place-create` (MESITA-6500; all but `consumer-places-suggest`, which the gate already lists, are `WEB_SIGNED_ADD` in `ef-caller-acl.test.ts`)
- `business` — a member of the place (the Business console and the phone app's Business side)
- `service` — a waiter on the waiter page (`apps/web-service`): scanning the guest's QR signs the tab in for that place (`service-sign-in`), with no account and no code
- `admin` — a Mesita operator (`apps/web-admin`)
- `agent` — an ElevenLabs phone agent, then its lane
- `webhook` — Stripe, Meta, ElevenLabs, Twilio, Supabase Auth
- `cron` — pg_cron
- `internal` — another Edge Function or the Render enricher
- `public` — no identity, a token in the URL (`public-calendar-feed-get`)

Retired, never reused. The pre-MESITA-5447 prefixes, renamed under MESITA-5449: `consumer-web` · `admin-web` · `business-web` · `visit-web` · `eleven-a1`…`eleven-a4` · `eleven-agent` · `meta-instagram` · `stripe-connect` · `supabase-auth` · `supabase-cron` · `supabase-edgefunc` · `enricher-cron` · `enricher-edgefunc`. Older: `validate-web` · `staff-web` · `gift-web` · `consumer-mcp` · `stripe-webhook` (Second Stage, removed by MESITA-2090) · `consumer-mobile` · `business-mobile` (the deleted native apps) · `reservationist-agent` · `supabase-dbtrigger` · `business-whats` · `twilio-webhook` · `guest-web` · `check-web`. Nothing else is registered or reserved. Adding a caller is a Mixed issue that edits Rules §2 first.
