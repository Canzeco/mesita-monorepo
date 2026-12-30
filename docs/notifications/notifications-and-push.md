# Notifications and push

A push is the phone's copy of one Me › Notifications row. Every push to a person about their own row goes through one sender, `_shared/notifications/push.ts`, which checks the event's switch, writes the text in the reader's language, sends it through Expo to each of their phones, and guarantees one push per row. This page covers how a phone registers, how a push is sent and retried, the catch-up for a phone that registers late, and the team pushes that have no row.

## A phone registers

The phone app (`apps/mobile/shared/src/features/notifications/push.ts`) sends this install's Expo push token to `consumer-push-register` whenever the phone already allows notifications, without a tap: when the app starts or a member signs in, when it comes back to the front (someone who just turned notifications on in Settings), when the phone's languages change, and when Expo rolls the token. The same token and languages are sent once per run. Mesita registers only a member (an account still in onboarding is anonymous to it); Mesita Business registers any signed-in account, a finished guest profile or not, so a place owner who never finished the guest onboarding still hears the team's bid pushes. The server admits both: `consumer-push-register` needs a signed-in, non-anonymous account, never a finished profile, and every Auth account has its `consumers` row. A failed registration is reported to Sentry as `push_register` with its reason.

`consumer-push-register` (body `{ install_id, token, locale?, app? }`) is the only way in, through `_shared/consumers/push-tokens.ts`, the one writer of `consumer_push_tokens`:

- One row per person and install, with the token and the phone's language stored as `en` or `es-MX` (null when it is neither; Portuguese is stored as `en`).
- **Each row says which app registered it** (`app`: `consumer` for Mesita, `wallet` for Mesita Wallet, `business` for Mesita Business, from the build's `thisApp`; a build that sends none counts as `consumer`, and a name the server does not know is not stored). A person with several apps has a row for each. Guest notices (reservations, credits, bills, Premier, the catch-up) go to `consumer` rows, and to `wallet` rows by [Mesita Wallet's rule](#mesita-wallet). `mini`, the name Mesita Wallet's test builds once registered, is still allowed in the table and is sent nothing. A team's bid push goes to the member's `business` rows, and to their `consumer` rows only while they have no `business` row, so a Business phone that has not registered since the split still hears its team (`membersDevices`, `pickTeamDevices` in `_shared/notifications/push.ts`). A `business` registration runs no guest catch-up.
- **A phone belongs to whoever is signed in on it.** Any other person's row with this install or this token is deleted first, so someone who signed out before their unregister reached the server stops getting pushes the moment someone else signs in.
- A person keeps their newest 10 installs; older ones are dropped.
- A token over 200 characters is a 400. An empty token, or the test guest, writes nothing.
- After saving a `consumer` row, it runs the catch-up (below) in the background.

Sign-out calls `consumer-push-unregister` (`{ install_id }`), which deletes that install's row. Expo saying a token belongs to no device (`DeviceNotRegistered`) deletes it too.

## Sending one push

The code that wrote a row calls `sendPush` with the row's id, its event type, its subject (the reservation, the purchase, the bill…) and a message builder:

1. **The switch.** `pushAllowed(eventType)` reads the admin console's switch for that type, uncached ([The switches](switches.md)). Off: nothing is sent, no phone is read, no try is used. The row stays in the list either way.
2. **The devices.** No registered phone: nothing is sent and no try is used. A Mesita Wallet install is left out unless it may hear this notice ([below](#mesita-wallet)).
3. **The claim.** One atomic SQL call, `consumer_push_event_claim(notification_id, event_type, subject_id)`, takes a try on the row's `consumer_push_sends` record. A claim is held two minutes at most, so of two senders arriving together one sends and the other does nothing. A row that does not exist takes no try. Each row gets three tries. The record holds only the row's id (`notification_id`, one record per row), the event type and subject of its first try, the tries used (`attempts`), `claimed_at` and `sent_at`.
4. **The text.** Each phone gets its own message in a language picked in order: the person's saved language (`consumers.locale`), else the language that phone registered with, else English. While the `guest_language` flag is off, every push is English, as the app is ([Languages](../languages/README.md)). Title: the place's name; body: the sentence from `push-text.ts`.
5. **Expo.** One request per app to Expo's push API carries its phones' messages (Expo refuses a request that mixes two apps), 10 seconds at most, retried up to three times within the claim (`deliverPush`). Expo answers one ticket per token. The push counts as sent only when at least one ticket is `ok`, and then `sent_at` is written. When every ticket is an error, the claim is given back and the try counted.

The `data` of a push carries short words for the app (the kind, the state, a role), never an amount, a token or a link. A failed send never throws into the work that already committed.

## The catch-up

When a phone registers, the person's rows of the last 24 hours that were never pushed are offered again through the same switch and the same claim (`offerUnsentPushes`), oldest first, so they stack on the lock screen in the order they happened. Each domain says which of its rows are still news, at most five per source:

- **Reservations** (`_shared/reservations/push.ts`): the newest row of each reservation, skipping a table that no longer stands (its time passed, it was cancelled, or it cannot be read), except the news that the place cancelled a table still to come. A counter-offer or proposed change is pushed only while the guest still owes the answer.
- **Credits and paid bills** each offer their own recent rows.

A row whose switch is off is skipped, and a row that already reached one of the person's phones is never sent again to a second phone.

Known limit: a sender killed after Expo accepted the push and before `sent_at` was written can cause one repeat if a phone registers again within 24 hours.

## Mesita Wallet

A guest's Mesita Wallet installs get a push only while the `wallet_push` flag is on (off today, until its push keys are in place), and only about one of [the guest's own places](../functions/my-places.md): the app never tells a guest of a place they did not add. The place comes from the row, or from its reservation. Bids, a won bid's credit, and what belongs to a place's team or its guarantor never reach it. This is settled before the claim, so a notice only Mesita Wallet would refuse uses no try, and each refusal is one log line with its reason (`_shared/notifications/wallet-push.ts`). Its Me › Notifications hides the same kinds, except "your bank account changed", which it lists. That page filters by kind, not by place. Before the flag goes on, two notices need a decision, because today's rule refuses both: a place cancelling the only table that tied a guest to it, and the bank change.

A guest with both apps gets a notice about an own place on both.

## Team pushes

A place's team hears about bids through `sendToMembers`, not `sendPush` ([What Mesita sends](what-mesita-sends.md)). These pushes are keyed by their own claim (`wallet_bid_team_push_claim`, one per bid, place and stage), not by a row, so they never show in Me › Notifications and have no catch-up. Every member's devices and saved languages are read in one query each before the claim, so a team with no device uses no try. Each member's own **New bid** switch and the admin switch `bid_team` both have to be on.

## Where the code lives

- `_shared/notifications/push.ts`: the sender, the claim, Expo, the catch-up loop, team sends.
- `_shared/notifications/wallet-push.ts`: what Mesita Wallet may hear.
- `_shared/notifications/push-text.ts`: every push sentence in `en` and `es-MX` (`PUSH_LOCALES`).
- `_shared/notifications/policy.ts`: the switches.
- Per domain, the words, the switch and the catch-up rule: `_shared/reservations/push.ts`, `_shared/wallet/credit-push.ts`, `_shared/bills/bill-paid-push.ts`, `_shared/wallet/bid-team-push.ts`.
- Tables: `consumer_notifications`, `consumer_push_tokens`, `consumer_push_sends`.
