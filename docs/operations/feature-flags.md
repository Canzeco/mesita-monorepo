# Feature flags

Because Mesita has only production, unfinished work ships dark behind a feature flag. A flag is a key of `app_config.feature_flags`, a JSON column on the one `app_config` row. The server decides: a flag is on only when its key holds the boolean `true`, and a client never reads the column, it is told by an Edge Function. A flag changes only by a migration, and the next request reads it.

## How a flag works

- **The list.** `FLAGS` in `supabase/supabase/functions/_shared/core/flags.ts` is every flag that exists, each with `about` (what turning it on shows) and `reader` (the server path that reads it, or null while nothing does). A name not in `FLAGS` is not a flag; a stored key that is no longer a flag is ignored.
- **The reader.** `readFlags(admin)` reads the column; `flagOn(admin, name)` answers one flag. A missing key, `false`, a non-boolean, a missing row and a failed read all read as off, so a flag never turns a half-built feature on by accident. Nothing is cached.
- **In SQL.** A database path reads the same column with the same rule, for example `internal.realtime_flag_on()` and `internal.bill_realtime_on()`.
- **To clients.** Clients get answers, not the column: `consumer-profile-get` answers `flags` to the phone (for example `flags.realtime`, `flags.guest_language`), and `business-identity-get` answers `flags` to the Business apps.
- **Switching.** A migration on `app_config.feature_flags`, for example `set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"<flag>": true}'::jsonb`, touching no other key. No console page flips a flag. Turning a flag off is the same kind of migration, and is the first move of a rollback ([Rollback](rollback.md)).
- **Adding and removing.** A new flag is one entry in `FLAGS`, with `reader: null` until a server path reads it. Once a feature is on for good, a follow-up issue deletes the entry and its `flagOn` calls.
- **Not a capability.** A finished product that an operator hides from the console (Reservations, Payments, Card, Premier, Rewards) is a [capability](../admins/capabilities.md), stored in `app_config.capabilities_config`, on unless switched off. A flag ships unfinished work dark.
- **Money switches.** Kill switches on money paths that are not flags live in `money_config` (for example Pause buying, `buying_paused`, on the admin console's money card at `/payments`); see [Credits](../credits/README.md).

## The flags

On in production (read 2026-12-23): `bids`, `bill_realtime`, `guest_language`, `business_language` and `genesis_premier_plans`. The first four are left on by a migration in the repo; `genesis_premier_plans` was switched on outside a migration and was already on in the 2026-12-11 read that `20270131120000_partners_on.sql` quotes. Every other flag is off.

| Flag | State | What it switches |
| --- | --- | --- |
| `bill_realtime` | on | Each Pay Bill bill's live topic ([Realtime](../realtime/bill-topic.md)). Off is the kill switch: both Pay Bill screens fall back to their 5-second read. |
| `guest_language` | on | The phone app reads in the guest's language (English or Spanish), Settings shows a Language row, and pushes follow the guest's language ([Languages](../languages/README.md)). |
| `business_language` | on | The Business Console and the phone's Business side read in the owner's language, and Account shows a Language row ([Languages](../languages/README.md)). |
| `genesis_partners` | off (not in the MVP, `20270205120000_partners_off.sql`; the screens hide it too, `REFERRALS_OPEN`) | Referral (partner) codes, commissions and Me › Referrals ([Referrals](../referrals/README.md)). |
| `realtime` | off (`20270201140300_realtime_off_until_enabled.sql`: Realtime is disabled for the Supabase project; enable it there before a migration turns this on) | Live updates on the guest, place and feed topics ([Realtime](../realtime/README.md)). |
| `bids` | on (live since MESITA-7601, Pato 2026-12-21; [Bids](../bids/README.md)) | Bid Credits: the bid doors, the Bid choice inside a place's Buy Credits and the bid team pushes ([Bids](../bids/README.md)). `consumer-bid-cancel` is never gated. |
| `commerce_terminate` | off (its gate is the lawyer's contract text) | Ending a Merchant account for good: Terminate on Business › Settings › Place and on Admin › Approvals, and both of its doors; and paying the debt it leaves, by card or by a recorded transfer; [collection](../credit-lines/collection.md), its case file and the guarantor's debt page. The webhook and the cron finish a payment already taken whatever the flag says ([Terminate a Merchant account](../credit-lines/terminate-a-commerce-account.md)). |
| `place_signal_notice` | off (Pato decides when owners are told) | Telling a place's owner, once, that guests reported it closed or not accepting credits: a Me › Notifications row with a "We're open" answer ([Signals](../closure/signals.md#telling-the-owner)). The signals themselves, and Admin › Approvals › Signals, do not read it. |
| `wallet_push` | off | Mesita Wallet's own notifications, about the guest's own places alone ([Notifications and push](../notifications/notifications-and-push.md#mesita-wallet)). Off until its push keys are in place. |
| `place_web_pay` | off (Pato decides when) | The one-place web app: on rewards.mesita.ai a guest who holds the place's card sees their credits there and uses Pay Bill ([Credits and Pay Bill on the web](../rewards/pay-page.md)). It shows only at the places listed in `app_config.web_places` (MESITA-8077), which is empty. It stops new QRs only; a bill already open goes on to its end. |
| `place_web_buy` | off (Pato decides when; a pilot place is signed first, MESITA-8076) | Buying credits on the one-place web app: a Small voucher, with a card typed in the browser, at the places listed in `app_config.web_places` ([Buy Credits on the web](../vouchers/buy-on-the-web.md)). It stops new purchases only; one already open goes on to its end. |
| `free_test_add` | on, temporary (ends 2027-01-12) | A second button in mesita.ai's Add a place box adds the place with no payment, for anyone, up to the day's limit ([The free test add](../creation/paid-add.md#the-free-test-add-temporary)). |
| `genesis_premier_plans` | on | Premier's one-time years gain upgrades for the difference, a queued renewal and the owner's purchase in the Business app; off, every door sells one year at the full price ([Premier](../premier/README.md)). It does not gate the add-a-place checkout. |
| `global_payouts` | off | Payouts to people: a guest adds a bank account on Stripe's form and Mesita staff send them money ([Paying people in their bank](../disputes-and-refunds/paying-people.md)). Needs Stripe's approval and the setup listed there first. |
| `claim_calls_live` | off | A place claim phones the place for real instead of accepting the test code ([Verifications](../verifications/README.md)). |
| `instagram_verification` | off | Verifying an Instagram handle by a DM. |
| `store_purchases` | off (its gate is MESITA-7222: the store agreements, the two products, the store server keys and the sandbox purchases, all Pato's) | The phone app buys Add a place and Premier through Apple's and Google's own sheet: the receipt door and the two store notification doors ([Store rules](../mobile-app/store-rules.md)). Off, the phone sells them exactly as today. |
| `special_vouchers` | off (its gate is Stripe, the tax advisor and the lawyer clearing them; the terms `special-2026-12` are a placeholder until then. The server is built, MESITA-7718; Activity › Funding shows with it, MESITA-7762) | Special vouchers and Mesita Capital. A place's request for Mesita Capital (`business-credit-line-request` with `kind: "special"`) answers 404 `not_available` while it is off; staff's decide, grant and list doors do not read it ([Balance limit › Two capacities](../credit-lines/README.md#two-capacities)). With `money_config.collect_special_share` it is the gate that lists and sells Special vouchers; alone it opens Admin's four `admin-special-*` doors ([Special vouchers](../vouchers/special.md)). |

Not a flag: `genesis_onboard`, and `premier_subscriptions` (deleted with the Premier subscription path, MESITA-7313). Payments shows the onboarding steps always; production may still store the key, and a stored key that is not a flag is ignored ([Onboarding: Payments](../business-app/onboarding-payments.md)).

The exact readers of each flag are the `reader` text in `flags.ts`; that file is the authority when this table and it disagree.
