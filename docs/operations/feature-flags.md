# Feature flags

Because Mesita has only production, unfinished work ships dark behind a feature flag. A flag is a key of `app_config.feature_flags`, a JSON column on the one `app_config` row. The server decides: a flag is on only when its key holds the boolean `true`, and a client never reads the column, it is told by an Edge Function. A flag changes only by a migration, and the next request reads it.

## How a flag works

- **The list.** `FLAGS` in `supabase/supabase/functions/_shared/core/flags.ts` is every flag that exists, each with `about` (what turning it on shows) and `reader` (the server path that reads it, or null while nothing does). A name not in `FLAGS` is not a flag; a stored key that is no longer a flag is ignored.
- **The reader.** `readFlags(admin)` reads the column; `flagOn(admin, name)` answers one flag. A missing key, `false`, a non-boolean, a missing row and a failed read all read as off, so a flag never turns a half-built feature on by accident. Nothing is cached.
- **In SQL.** A database path reads the same column with the same rule, for example `internal.realtime_flag_on()` and `internal.bill_realtime_on()`.
- **To clients.** Clients get answers, not the column: `consumer-profile-get` answers `flags` to the phone (for example `flags.realtime`, `flags.guest_language`), and `business-identity-get` answers `flags` to the Business apps.
- **Switching.** A migration on `app_config.feature_flags`, for example `set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"<flag>": true}'::jsonb`, touching no other key. No console page flips a flag. Turning a flag off is the same kind of migration, and is the first move of a rollback ([Rollback](rollback.md)).
- **Adding and removing.** A new flag is one entry in `FLAGS`, with `reader: null` until a server path reads it. Once a feature is on for good, a follow-up issue deletes the entry and its `flagOn` calls.
- **Money switches.** Kill switches on money paths that are not flags live in `money_config` (for example Pause buying, `buying_paused`, on the admin console's money card at `/payments`); see [Credits](../credits/README.md).

## The flags

On in production: the five that a migration in the repo turned on. Every other flag is off.

| Flag | State | What it switches |
| --- | --- | --- |
| `bill_realtime` | on | Each Pay Bill bill's live topic ([Realtime](../realtime/bill-topic.md)). Off is the kill switch: both Pay Bill screens fall back to their 5-second read. |
| `guest_language` | on | The phone app reads in the guest's language (English, Spanish or Brazilian Portuguese), Settings shows a Language row, and pushes follow the guest's language ([Languages](../languages/README.md)). |
| `business_language` | on | The Business Console and the phone's Business side read in the owner's language, and Account shows a Language row ([Languages](../languages/README.md)). |
| `realtime` | off (MESITA-6820: on by `20270201020000_realtime_on.sql`, off again by `20270201140300_realtime_off_until_enabled.sql` because Realtime is disabled for the Supabase project; enable it there first) | Live updates on the guest, place and feed topics ([Realtime](../realtime/README.md)). |
| `bids` | off (MESITA-6839, again MESITA-6887 after a few hours on: not live at launch; guests see Bid Credits as Coming soon, [Bids](../bids/README.md)) | Bid Credits: the bid doors, the place screen's Bid Credits button and the bid team pushes ([Bids](../bids/README.md)). `consumer-bid-cancel` is never gated. |
| `credit_account_document` | off | The credits agreement document in the onboarding steps; nothing reads it yet. |
| `genesis_premier_plans` | off | Premier bundles, upgrades and renewals in add-a-place and the Business app ([Premier](../premier/README.md)). |
| `premier_subscriptions` | off | Premier sold as a yearly Stripe subscription instead of 365-day packs. |
| `genesis_partners` | off | Referral (partner) codes, commissions and Me › Partners ([Referrals](../referrals/README.md)). |
| `claim_calls_live` | off | A place claim phones the place for real instead of accepting the test code ([Verifications](../verifications/README.md)). |
| `instagram_verification` | off | Verifying an Instagram handle by a DM. |

Removed: `genesis_onboard` (MESITA-5915). Since MESITA-6353 Payments shows the onboarding steps whatever it said, so nothing read it; production may still store the key, and a stored key that is no longer a flag is ignored ([Onboarding: Payments](../business-app/onboarding-payments.md)).

The exact readers of each flag are the `reader` text in `flags.ts`; that file is the authority when this table and it disagree.
