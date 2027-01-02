# Names and callers

Every Edge Function is named `<caller>-<thing>-<verb>`, and the caller word is the function's access rule: who may call it, never which app or device they use. The set of callers is closed, written in 📜 [Rules §2](../../rules/README.md) and held in code by `CALLERS` in `supabase/supabase/functions/_shared/guards/ef-caller-acl.test.ts`. This page is the one list Functions keeps, because a retired prefix must never come back.

## The nine callers

| Caller | Who | Where it calls from |
| --- | --- | --- |
| `consumer` | A guest. | The phone app (`apps/mobile`), Mesita Go in `apps/web-go`, and the guest web in `apps/web-landing`, which is anonymous (below). |
| `business` | A member of a place: its owner or an editor. | Mesita Business (`apps/web-business`) and the phone app's Business side. |
| `service` | A waiter at the table. | The waiter page (`apps/web-service`). It has no account: scanning the guest's QR signs the page in for that place (`service-sign-in`). |
| `admin` | A Mesita operator. | The admin console (`apps/web-admin`). |
| `agent` | An ElevenLabs phone agent, then its lane (`agent-place-reservation-find`). | ElevenLabs tool calls. |
| `webhook` | A vendor: Stripe, Meta, ElevenLabs, Twilio, Supabase Auth. | The vendor's servers. |
| `cron` | pg_cron. | Scheduled jobs in Postgres. |
| `internal` | Another Edge Function, or the Render enricher. | Server to server. |
| `public` | Nobody in particular: a token in the URL proves the right, or the answer is public. | Calendar apps (`public-calendar-feed-get`, by its token); older copies of mesita.ai (`public-capabilities-get`: four fixed booleans, no token, no input; no app in the repo calls it since MESITA-8177). |

Adding a caller is a Mixed issue that edits Rules §2 first.

## The guest web is anonymous

`apps/web-landing` (mesita.ai) never signs anyone in. It may name only the `consumer-*` functions that the shared anonymous gate (`packages/place-profile/src/lib/anonymous-gate.ts`) marks open or quiet, plus those listed in `WEB_ANONYMOUS_ADD`: `consumer-places-suggest`, `consumer-place-create-anonymous-get` and `consumer-place-create-anonymous-start`, the ungated calls behind Add a place, and `consumer-premier-anonymous-get` and `consumer-premier-anonymous-start`, behind a place's Upgrade page (MESITA-6904), and `consumer-contact-send`, the Contact form (MESITA-7445), and `consumer-go-doors-get`, which says whether Reserve opens Mesita Go (MESITA-8275). A visitor's `consumer-activity-track` passes the gate only for `kind: "viewed"`. The test `GUEST-WEB-ANONYMOUS` in `ef-caller-acl.test.ts` reads the gate's own lists and fails on any other consumer function named in the web's source. How the web behaves is in [Guest web](../guest-web/README.md).

## What the tests check

- **`CALLERS`**: every function folder's first word is one of the nine.
- **`EF-NAME-IS-THE-ACL`**: a function whose caller has an app of its own (`admin`, `consumer`, `business`, `service`) is named as a quoted string only in that caller's apps: `consumer` in `mobile`, `web-landing` and `web-go`, `business` in `web-business` and `mobile`, `service` in `web-service`, `admin` in `web-admin`. Two reviewed exceptions are frozen in `GRANDFATHERED_VIOLATIONS`: the super-admin Special Actions card in Mesita Business calls `admin-place-reviews-reload`, and so does its twin on the phone's Business › Admin. The list may only shrink; a stale entry fails too.
- **`app-ef-calls-exist.test.ts`**: every function an app names has a folder, so retiring a function an app still calls fails CI. Neither test asks for the opposite, a function no app calls.
- **`internal-callers.test.ts`**: every function that runs the internal role check is on the list in `_shared/core/internal.ts` and runs with `verify_jwt = true` ([doors](doors.md)).

## Retired, never reused

`consumer-web` · `admin-web` · `business-web` · `visit-web` · `eleven-a1`…`eleven-a4` · `eleven-agent` · `meta-instagram` · `stripe-connect` · `supabase-auth` · `supabase-cron` · `supabase-edgefunc` · `enricher-cron` · `enricher-edgefunc` · `validate-web` · `staff-web` · `gift-web` · `consumer-mcp` · `stripe-webhook` · `consumer-mobile` · `business-mobile` · `reservationist-agent` · `supabase-dbtrigger` · `business-whats` · `twilio-webhook` · `guest-web` · `check-web`.

Five functions retired with the guarantor on 2027-01-02 (MESITA-8238, [Gone for good](../operations/gone.md)): `business-guarantor-link-create` · `consumer-guarantor-link-get` · `consumer-guarantor-sign` · `consumer-guarantor-debt-get` · `consumer-guarantor-debt-start`.

Two function names, deleted with the AI chat Memo on 2027-01-02 (MESITA-8237), are never reused either: `consumer-memo-ask` · `internal-memo-config-get`.

A retired function that something outside the code still calls stays deployed only while `supabase/scripts/retired-efs-keep.txt` lists it ([deploy](deploy.md)); the list is empty today. Nothing else is registered or reserved.
