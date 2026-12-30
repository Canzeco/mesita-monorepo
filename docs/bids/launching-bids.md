# Bids are live, and how to close them

Bids are in the MVP (Pato, 2026-12-21: "return bids system", "yes, both for the mvp"). Migration `20270209090000_bids_live.sql` (MESITA-7601) sets the `bids` flag true; it undoes `20270201090000_bids_off.sql`, which had kept them off since 2026-12-13. The Coming soon promo (MESITA-7224) is gone from the phone (MESITA-7599). Since MESITA-7662 (Pato, 2026-12-22) a bid is fixed: two sizes, a bonus that never moves, 10 minutes, Not now or Accept; production held no bid when the rule changed. This page says what is on, the whole system in one read, what is left after the switch, and how to close them.

## What a guest sees

- **Buy Credits** offers Bid after the three vouchers, on the Offers page of a place the bids read lists with a bid left; it opens Send a bid (`/pay/bid`) with that place picked. Pay has no Bid Credits tile and no card has a Bid Bonus (MESITA-7775).
- **Tell me when it's ready** is gone with the Coming soon page (MESITA-7599), and its list with it (MESITA-7602, [The promo's list](#the-promos-list)).
- **Places** see Bids in Business, on the web. The team's push goes to the Mesita Business phone app, or, while that app is paused, to the owner's Mesita app.

## Why one city first was the plan

A bid is a race, so it needs several places near the guest that watch their phones and answer within 10 minutes. Few places means most bids expire with no answer. The flag has no per-city setting: limiting bids to one city means turning off `place_settings.bids` at the places elsewhere.

## The promo's list

While bids were off, the Coming soon page's **Tell me when it's ready** button saved the guest in `bid_interest` (MESITA-7224), and `admin-bid-interest-notify` was built to tell them once when bids opened: one Me › Notifications row of kind `bids_open` and its push, "Bid Credits are here. Send your first bid." ("Ya llegaron los Bid Credits. Envía tu primera oferta."), stamped so a second run told nobody (MESITA-7598).

It ran once on 2026-12-21, after the switch: production held 0 guests in `bid_interest`, so it told nobody and sent nothing. Then the list went (MESITA-7602): the Edge Functions `consumer-bid-interest-get`, `consumer-bid-interest-save` and `admin-bid-interest-notify` are deleted from the repo and the cloud, with `_shared/wallet/bid-interest.ts` and the admin FAQ that counted the guests waiting. Once that deploy was live, migration `20270211100000_bid_interest_drop.sql` dropped the table and SQL `bid_interest_tell` (MESITA-7615), still with 0 rows; it waited for the deploy because a migration may drop only what the deployed functions no longer use. The same PR took `bid_interest` off the account close's personal rows (`delete-history-free.ts`).

What stays: the notification kind `bids_open` (one per guest at most), in the kind list, the table's check and its one-per-guest index. Nothing writes the kind now. Its push switch `bids_open` and its sentence in `push-text.ts` stayed at first, then went too (MESITA-7954): no sender asked the switch or read the sentence, and the phone never read either, since it writes the row's words from its own catalog. The phone draws the row (MESITA-7607): Me › Notifications shows it in the app's language, and a tap on the row or on the push opens Pay › Send a bid ([Me › Notifications](../notifications/me-notifications.md)).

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

## After the switch

Each still holds, because a bid fails without it:

1. **Pushes reach phones.** A place has 10 minutes to answer and learns of a bid only by push. The Mesita Business phone app is paused (MESITA-8132), so it reaches the owner's Mesita app and opens the bid on business.mesita.ai; no phone has been seen to receive one yet.
2. **Places can be charged into.** A bid goes only to a place with Commerce on, its Stripe account charging, card payments on, its Bids switch on (`place_settings.bids`, on by default) and room in its balance limit for the bid's full credit.
3. **The fee.** Mesita's 5% is collected only while `money_config.collect_fee` is on; the Bids pages follow it (MESITA-7595).

Then, in this order:

1. The migration reaches the cloud in the session that merges it (I-5).
2. The guest landing says Bid Credits is live (MESITA-7600), merged with this switch.
3. The guests in `bid_interest` are told: done 2026-12-21, 0 guests ([The promo's list](#the-promos-list)).
4. The two `consumer-bid-interest-*` functions and the sender are deleted: done (MESITA-7602). The table and `bid_interest_tell` are dropped: done (MESITA-7615).

## Closing them

A migration sets `feature_flags.bids` to false ([Feature flags](../operations/feature-flags.md)), or Admin › Flags. Every bid door then answers 404 except the guest's Cancel, so a live bid can always be taken back.
