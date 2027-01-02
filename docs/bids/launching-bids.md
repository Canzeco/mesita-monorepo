# Bids are switched off, and how to bring them back

> **Not in the MVP** (Pato, 2027-01-02, MESITA-8235). Migration `20270212012000_bids_off_mvp.sql` sets the `bids` flag false. Nothing was deleted. **To bring it back:** a migration sets the flag true, `bids` goes to true for Mesita in `apps/mobile/shared/src/lib/app-features.ts`, and the other steps are in [Future › Bid Credits](../future/bids.md#steps-to-bring-it-back).

Bids have been off, on and off: off on 2026-12-13 (`20270201090000_bids_off.sql`), on since 2026-12-21 (`20270209090000_bids_live.sql`, MESITA-7601), off again on 2027-01-02. Production held no bid at the last switch. This page says what is off, what still runs, and the whole system in one read.

## What is off

- **Sending, accepting, Not now and changing the card** answer 404 `not_available` (`consumer-bid-send`, `business-bid-accept`, `business-bid-decline`, `consumer-bid-card`), and the team gets no bid push.
- **The phone** has no Bid in Buy Credits, no Send a bid, Pick places or How it works, and no live bid on Pay. `/pay/bid`, `/pay/bid-how` and an old `bids_open` notification open Buy Credits. Builds installed before this already hide Bid, since the server lists no place that takes one.
- **Business on the web** has no Bid Credits row in Partner › Prepaid Vouchers, and no live bids, How it works or count in Activity.
- **mesita.ai** says Mesita Bids is not available yet, on the thesis page.

## What still runs

Money and records never depend on the flag:

| What | How |
| --- | --- |
| The guest's Cancel | `consumer-bid-cancel` is never gated |
| A bid past its time, or an Accept left halfway | the crons `expire-bids` and `settle-wallet` finish it |
| Credit already won | spendable as before; a bonus still waiting lands on time; a refund or a dispute takes it back |
| The guest's bid tickets | Tickets shows Bids to a guest who has any. `consumer-bids-list` answers their bids with no places, and 404 to a guest with none |
| The place's past bids | Activity › Vouchers shows them at a place that was sent any. `business-bid-list` answers `live: []` with the history and the numbers, and 404 to a place with none; its `live` scope answers 404 |
| The place's money | its Vouchers, Customers and Payouts records do not read the flag |
| Mesita's view | Admin › Activity › Bids lists every bid |
| The place's own Bids setting, and `bid_config` | kept as they were |

## Why one city first was the plan

A bid is a race, so it needs several places near the guest that watch their phones and answer within 10 minutes. Few places means most bids expire with no answer. The flag has no per-city setting: limiting bids to one city means turning off `place_settings.bids` at the places elsewhere.

## The promo's list

While bids were off, the Coming soon page's **Tell me when it's ready** button saved the guest in `bid_interest` (MESITA-7224), and `admin-bid-interest-notify` was built to tell them once when bids opened: one Me › Notifications row of kind `bids_open` and its push, "Bid Credits are here. Send your first bid." ("Ya llegaron los Bid Credits. Envía tu primera oferta."), stamped so a second run told nobody (MESITA-7598).

It ran once on 2026-12-21, after the switch: production held 0 guests in `bid_interest`, so it told nobody and sent nothing. Then the list went (MESITA-7602): the Edge Functions `consumer-bid-interest-get`, `consumer-bid-interest-save` and `admin-bid-interest-notify` are deleted from the repo and the cloud, with `_shared/wallet/bid-interest.ts` and the admin FAQ that counted the guests waiting. Once that deploy was live, migration `20270211100000_bid_interest_drop.sql` dropped the table and SQL `bid_interest_tell` (MESITA-7615), still with 0 rows; it waited for the deploy because a migration may drop only what the deployed functions no longer use. The same PR took `bid_interest` off the account close's personal rows (`delete-history-free.ts`).

What stays: the notification kind `bids_open` (one per guest at most), in the kind list, the table's check and its one-per-guest index. Nothing writes the kind now. Its push switch `bids_open` and its sentence in `push-text.ts` stayed at first, then went too (MESITA-7954): no sender asked the switch or read the sentence, and the phone never read either, since it writes the row's words from its own catalog. The phone draws the row (MESITA-7607): Me › Notifications shows it in the app's language, and a tap on the row or on the push opens Send a bid, or Buy Credits while bids are off ([Me › Notifications](../notifications/me-notifications.md)).

## The whole system in one read

| Part | What it does | Where |
| --- | --- | --- |
| The offer | a Small Bid of MX$200 or a Big Bid of MX$2,000 (US$10, US$100) to 2 to 20 places for 10 minutes | [How a bid works](overview.md) |
| The bonus | fixed by the size: +30% Small, +40% Big; it lands 3 hours after the win | [The fixed bonus](overview.md#the-fixed-bonus) |
| Bids left | a place takes bids while its balance limit has room for the full credit | [Bids left](overview.md#bids-left) |
| The guest's screens | Send a bid, Pick places, Bid sent, the ticket | [Bid Credits on the phone](mobile-app.md), [The bid ticket](ticket.md) |
| The place's pages | live bids to answer, Not now or Accept, and every past bid | [Bids on the Business side](business-app.md) |
| Accept and the charge | the first place to accept wins; only then is the saved card charged | [Accepting a bid](accepting.md) |
| The states | live, accepting, accepted, expired, cancelled, failed, and every unhappy path | [The bid lifecycle](lifecycle.md) |
| The pushes | the team once, when a bid arrives; the guest when it ends | [The bid pushes](team-pushes.md) |
| The money | the place gets 95% and Mesita 5% once fee collection is on | [Mesita's fee on bids](mesitas-fee.md) |
| Mesita's view | every bid, each place's answer and the money | [Admin › Activity › Bids](../admins/bids.md) |

## What must hold before they return

A bid fails without each of these:

1. **Pushes reach phones.** A place has 10 minutes to answer and learns of a bid only by push. The Mesita Business phone app is paused (MESITA-8132), so the push reaches the owner's Mesita app and opens the bid on business.mesita.ai; no phone has been seen to receive one yet.
2. **Places can be charged into.** A bid goes only to a place with Commerce on, its Stripe account charging, card payments on, its Bids switch on (`place_settings.bids`, on by default) and room in its balance limit for the bid's full credit.
3. **The fee.** Mesita's 5% is collected only while `money_config.collect_fee` is on; the Bids pages follow it (MESITA-7595).

## Closing them

A migration sets `feature_flags.bids` to false ([Feature flags](../operations/feature-flags.md)); no console page does it. Before it runs, read that no bid is `live` or `accepting`, or let the minute cron finish them. Never cancel or edit a bid by hand.
