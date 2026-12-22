# Bids are live, and how to close them

Bids are in the MVP (Pato, 2026-12-21: "return bids system", "yes, both for the mvp"). Migration `20270209090000_bids_live.sql` (MESITA-7601) sets the `bids` flag true; it undoes `20270201090000_bids_off.sql`, which had kept them off since 2026-12-13. The Coming soon promo (MESITA-7224) is gone from the phone (MESITA-7599). This page says what is on, the whole system in one read, what is left after the switch, and how to close them.

## What a guest sees

- **Pay** shows the blue Bid Credits tile; it opens Send a bid (`/pay/bid`). Place profiles draw Bid Credits for a place whose own Bids switch is on.
- **Tell me when it's ready** is gone with the Coming soon page (MESITA-7599), and its list with it (MESITA-7602, [The promo's list](#the-promos-list)).
- **Places** see Bids in Business, on the web and in the Mesita Business phone app, and get the team's three pushes on that app.

## Why one city first was the plan

A bid is a race, so it needs several places near the guest that watch their phones and answer within the hour. Few places means most bids expire with no answer. The flag has no per-city setting: limiting bids to one city means turning off `place_settings.bids` at the places elsewhere.

## The promo's list

While bids were off, the Coming soon page's **Tell me when it's ready** button saved the guest in `bid_interest` (MESITA-7224), and `admin-bid-interest-notify` was built to tell them once when bids opened: one Me › Notifications row of kind `bids_open` and its push, "Bid Credits are here. Send your first bid." ("Ya llegaron los Bid Credits. Envía tu primera oferta."), stamped so a second run told nobody (MESITA-7598).

It ran once on 2026-12-21, after the switch: production held 0 guests in `bid_interest`, so it told nobody and sent nothing. Then the list went (MESITA-7602): the Edge Functions `consumer-bid-interest-get`, `consumer-bid-interest-save` and `admin-bid-interest-notify` are deleted from the repo and the cloud, with `_shared/wallet/bid-interest.ts` and the admin FAQ that counted the guests waiting. Once that deploy was live, migration `20270211100000_bid_interest_drop.sql` dropped the table and SQL `bid_interest_tell` (MESITA-7615), still with 0 rows; it waited for the deploy because a migration may drop only what the deployed functions no longer use. The same PR took `bid_interest` off the account close's personal rows (`delete-history-free.ts`).

What stays: the notification kind `bids_open` (one per guest at most), its push switch `bids_open` ([Push switches](../notifications/switches.md)) and its sentence in `push-text.ts`. Nothing writes the kind now. The phone draws the row (MESITA-7607): Me › Notifications shows it in the app's language, and a tap on the row or on the push opens Pay › Send a bid ([Me › Notifications](../notifications/me-notifications.md)).

## The whole system in one read

| Part | What it does | Where |
| --- | --- | --- |
| The offer | MX$200, 500 or 1,000 (US$20 to 500) to 2 to 20 places for 1 hour | [How a bid works](overview.md) |
| The bonus | starts at 50%, falls 1 point every 2 minutes, ends at 20% | [The falling bonus](overview.md#the-falling-bonus) |
| The guest's screens | Send a bid, Pick places, the live bid, the ticket | [Bid Credits on the phone](mobile-app.md), [The bid ticket](ticket.md) |
| The place's pages | live bids to accept, and every past bid | [Bids on the Business side](business-app.md) |
| Accept and the charge | the first place to accept wins; only then is the saved card charged | [Accepting a bid](accepting.md) |
| The states | live, accepting, accepted, expired, cancelled, failed, and every unhappy path | [The bid lifecycle](lifecycle.md) |
| The pushes | the team three times while a bid is live; the guest when it ends | [The bid pushes](team-pushes.md) |
| The money | the place gets 95% and Mesita 5% once fee collection is on | [Mesita's fee on bids](mesitas-fee.md) |

## After the switch

Each still holds, because a bid fails without it:

1. **Pushes reach phones.** A place has an hour to answer and learns of a bid only by push to the Mesita Business phone app (A11 MESITA-7591, A12 MESITA-6833).
2. **Places can be charged into.** A bid goes only to a place with Commerce on, its Stripe account charging, card payments on and its Bids switch on (`place_settings.bids`, on by default).
3. **The fee.** Mesita's 5% is collected only while `money_config.collect_fee` is on; the Bids pages follow it (MESITA-7595).

Then, in this order:

1. The migration reaches the cloud in the session that merges it (I-5).
2. The guest landing says Bid Credits is live (MESITA-7600), merged with this switch.
3. The guests in `bid_interest` are told: done 2026-12-21, 0 guests ([The promo's list](#the-promos-list)).
4. The two `consumer-bid-interest-*` functions and the sender are deleted: done (MESITA-7602). The table and `bid_interest_tell` are dropped: done (MESITA-7615).

## Closing them

A migration sets `feature_flags.bids` to false ([Feature flags](../operations/feature-flags.md)), or Admin › Flags. Every bid door then answers 404 except the guest's Cancel, so a live bid can always be taken back.
