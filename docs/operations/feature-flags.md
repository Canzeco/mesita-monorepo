# Feature flags

Because Mesita has only production, unfinished work ships dark behind a feature flag. A flag is a key of `app_config.feature_flags`, a JSON column on the one `app_config` row. The server decides: a flag is on only when its key holds the boolean `true`, and a client never reads the column, it is told by an Edge Function. A flag changes only by a migration, and the next request reads it.

## How a flag works

- **The list.** `FLAGS` in `supabase/supabase/functions/_shared/core/flags.ts` is every flag that exists, each with `about` (what turning it on shows) and `reader` (the server path that reads it, or null while nothing does). A name not in `FLAGS` is not a flag; a stored key that is no longer a flag is ignored.
- **The reader.** `readFlags(admin)` reads the column; `flagOn(admin, name)` answers one flag. A missing key, `false`, a non-boolean, a missing row and a failed read all read as off, so a flag never turns a half-built feature on by accident. Nothing is cached.
- **In SQL.** A database path reads the same column with the same rule, for example `internal.realtime_flag_on()` and `internal.bill_realtime_on()`.
- **To clients.** Clients get answers, not the column: `consumer-profile-get` answers `flags` to the phone (for example `flags.realtime`, `flags.guest_language`), and `business-identity-get` answers `flags` to the Business apps.
- **Switching.** A migration on `app_config.feature_flags`, for example `set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"<flag>": true}'::jsonb`, touching no other key. No console page flips a flag. Turning a flag off is the same kind of migration, and is the first move of a rollback ([Rollback](rollback.md)).
- **Adding and removing.** A new flag is one entry in `FLAGS`, with `reader: null` until a server path reads it. Once a feature is on for good, a follow-up issue deletes the entry and its `flagOn` calls.
- **There is no other product switch.** The Capabilities switches are gone (Pato, 2026-12-30, MESITA-8177: "we will only one version"): Reservations, Payments, Card and Premier are always on, and Rewards is gone. Phone builds already installed still read `capabilities` from `consumer-profile-get`, `business-identity-get`, `consumer-place-get` and `consumer-places-list`, so those answers, and `public-capabilities-get`, carry one fixed value, `CAPABILITIES` in `_shared/core/capabilities.ts`: those four, true. A missing `rewards` reads as off in those builds. Nothing in the repo decides by it.
- **Money switches.** Kill switches on money paths that are not flags live in `money_config` (for example Pause buying, `buying_paused`, on the admin console's money card at `/payments`); see [Credits](../credits/README.md).

## The flags

On in production: `bill_realtime`, `guest_language`, `business_language` and `genesis_premier_plans`. The first three are left on by a migration in the repo; `genesis_premier_plans` was switched on outside a migration and was already on in the 2026-12-11 read that `20270131120000_partners_on.sql` quotes. Every other flag is off.

| Flag | State | What it switches |
| --- | --- | --- |
| `bill_realtime` | on | Each Pay Bill bill's live topic ([Realtime](../realtime/bill-topic.md)). Off is the kill switch: both Pay Bill screens fall back to their 5-second read. |
| `guest_language` | on | The phone app reads in the guest's language (English or Spanish), Settings shows a Language row, and pushes follow the guest's language ([Languages](../languages/README.md)). |
| `business_language` | on | The Business Console and the phone's Business side read in the owner's language, and Account shows a Language row ([Languages](../languages/README.md)). |
| `realtime` | off (`20270201140300_realtime_off_until_enabled.sql`: Realtime is disabled for the Supabase project; enable it there before a migration turns this on) | Live updates on the guest, place and feed topics ([Realtime](../realtime/README.md)). |
| `commerce_terminate` | off (its gate is the lawyer's contract text) | Ending a Partner account for good: Terminate on Business › Settings › Place and on Admin › Approvals, and both of its doors; and paying the debt it leaves, by card or by a recorded transfer; [collection](../credit-lines/collection.md) and its case file. The webhook and the cron finish a payment already taken whatever the flag says ([Terminate a Partner account](../credit-lines/terminate-a-commerce-account.md)). |
| `place_signal_notice` | off (Pato decides when owners are told) | Telling a place's owner, once, that guests reported it closed or not accepting credits: a Me › Notifications row with a "We're open" answer ([Signals](../closure/signals.md#telling-the-owner)). The signals themselves, and Admin › Approvals › Signals, do not read it. |
| `wallet_push` | off | Mesita Wallet's own notifications, about the guest's own places alone ([Notifications and push](../notifications/notifications-and-push.md#mesita-wallet)). Off until its push keys are in place. |
| `free_test_add` | on, temporary (ends 2027-01-12) | A second button in mesita.ai's Add a place box adds the place with no payment, for anyone, up to the day's limit ([The free test add](../creation/paid-add.md#the-free-test-add-temporary)). |
| `genesis_premier_plans` | on | Premier's one-time years gain upgrades for the difference, a queued renewal and the owner's purchase in the Business app; off, every door sells one year at the full price ([Premier](../premier/README.md)). It does not gate the add-a-place checkout. |
| `global_payouts` | off | Payouts to people: a guest adds a bank account on Stripe's form and Mesita staff send them money ([Paying people in their bank](../disputes-and-refunds/paying-people.md)). Needs Stripe's approval and the setup listed there first. |
| `claim_calls_live` | off | A place claim phones the place for real instead of accepting the test code ([Verifications](../verifications/README.md)). |
| `store_purchases` | off (its gate is MESITA-7222: the store agreements, the two products, the store server keys and the sandbox purchases, all Pato's) | The phone app buys Add a place and Premier through Apple's and Google's own sheet: the receipt door and the two store notification doors ([Store rules](../mobile-app/store-rules.md)). Off, the phone sells them exactly as today. |
| `go_premier`, `go_vouchers`, `go_gifts`, `go_add`, `go_reservations` | off (Pato decides, door by door) | One door each of [Mesita Go](../future/mesita-go.md), go.mesita.ai. Only Premier is built: its start reads the flag again, and it also needs Go's secret (MESITA-8186). Turning on another sells nothing. |
| `mesita_capital` | off (`special_vouchers` until MESITA-8250; its gate is Stripe, the tax advisor and the lawyer clearing it, and the terms `special-2026-12` are a placeholder until then) | [Mesita Capital](../credit-lines/mesita-capital.md). A place's request for Growth capacity (`business-credit-line-request` with `kind: "special"`) answers 404 `not_available` while it is off; staff's decide, grant and list doors do not read it ([Balance limit › Two capacities](../credit-lines/README.md#two-capacities)). It shows Partner › Capital and Activity › Injections, and opens Admin's three `admin-special-*` doors. |

Not a flag: `genesis_onboard`, and `premier_subscriptions` (deleted with the Premier subscription path, MESITA-7313). Payments shows the onboarding steps always; production may still store the key, and a stored key that is not a flag is ignored ([Onboarding: Payments](../business-app/onboarding-payments.md)).

The exact readers of each flag are the `reader` text in `flags.ts`; that file is the authority when this table and it disagree.
