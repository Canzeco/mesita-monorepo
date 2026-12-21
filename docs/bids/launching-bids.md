# Bids are live, and how to close them

Bids are in the MVP (Pato, 2026-12-21: "return bids system", "yes, both for the mvp"). Migration `20270209090000_bids_live.sql` (MESITA-7601) sets the `bids` flag true; it undoes `20270201090000_bids_off.sql`, which had kept them off since 2026-12-13. The Coming soon promo (MESITA-7224) is gone from the phone (MESITA-7599). This page says what is on, the whole system in one read, what is left after the switch, and how to close them.

## What a guest sees

- **Pay** shows the blue Bid Credits tile; it opens Send a bid (`/pay/bid`). Place profiles draw Bid Credits for a place whose own Bids switch is on.
- **Tell me when it's ready** is gone with the Coming soon page (MESITA-7599). The guests who pressed it while it stood are in `bid_interest`.
- **Places** see Bids in Business, on the web and in the Mesita Business phone app, and get the team's three pushes on that app.

## Why one city first was the plan

A bid is a race, so it needs several places near the guest that watch their phones and answer within the hour. Few places means most bids expire with no answer. The flag has no per-city setting: limiting bids to one city means turning off `place_settings.bids` at the places elsewhere.

## Who wants bids

`bid_interest` holds one row per guest who pressed the button: `consumer_id`, `created_at`, and `told_at` once they were told bids are open. `consumer-bid-interest-get` answers whether the caller is in it, `consumer-bid-interest-save` adds them once; neither is behind the `bids` flag. The code is `_shared/wallet/bid-interest.ts`. The table is service role only, a closed account's row is deleted with it, and a database reset empties it.

No screen shows the count. An agent reads it, without the test guest:

```sql
select count(*)
  from bid_interest i
  join consumers c on c.id = i.consumer_id
 where not c.is_test_guest;
```

Nothing is sent by itself when bids open. Telling these guests is a step after the switch, below.

## Telling them

`admin-bid-interest-notify` tells them, once (MESITA-7598). An admin calls it once the `bids` flag is on; while the flag is off it answers 409 `bids_off` and writes nothing. No app calls it.

- **What a guest gets.** One Me › Notifications row, kind `bids_open`, and its push: Mesita over "Bid Credits are here. Send your first bid." ("Ya llegaron los Bid Credits. Envía tu primera oferta."). The push goes to the guest's Mesita installs through the one sender, under its own switch `bids_open` ([Push switches](../notifications/switches.md)); its data is only `{ kind: "bids_open" }`.
- **Once.** SQL `bid_interest_tell` locks up to 500 guests not yet told, writes each one's row and stamps `bid_interest.told_at` in one step; a told guest is never returned again, and an index allows one `bids_open` row per guest. A second run tells nobody and sends nothing. The push is keyed by the row's claim, like every push.
- **Many guests.** It answers `{ told, offered, more }`; `more` is true when a full batch of 500 went out, so run it again until it is false.
- **A guest with no phone yet** keeps the row and gets no push: there is no catch-up for `bids_open` when a device registers.
- **The phone draws the row** (MESITA-7607): Me › Notifications shows it in the app's language, and a tap on the row or on the push opens Pay › Send a bid ([Me › Notifications](../notifications/me-notifications.md)). A phone on a build from before it skips the row and its push opens Notifications.

The code is `tellBidInterest` in `_shared/wallet/bid-interest.ts`.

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
| The money | the place gets 90% and Mesita 10% once fee collection is on | [Mesita's 10% fee](mesitas-fee.md) |

## After the switch

Each still holds, because a bid fails without it:

1. **Pushes reach phones.** A place has an hour to answer and learns of a bid only by push to the Mesita Business phone app (A11 MESITA-7591, A12 MESITA-6833).
2. **Places can be charged into.** A bid goes only to a place with Commerce on, its Stripe account charging, card payments on and its Bids switch on (`place_settings.bids`, on by default).
3. **The fee.** Mesita's 10% is collected only while `money_config.collect_fee` is on; the Bids pages follow it (MESITA-7595).

Then, in this order:

1. The migration reaches the cloud in the session that merges it (I-5).
2. The guest landing says Bid Credits is live (MESITA-7600), merged with this switch.
3. The guests in `bid_interest` are told: an admin runs `admin-bid-interest-notify` until `more` is false ([Telling them](#telling-them)).
4. The two `consumer-bid-interest-*` functions and the table are deleted (MESITA-7602).

## Closing them

A migration sets `feature_flags.bids` to false ([Feature flags](../operations/feature-flags.md)), or Admin › Flags. Every bid door then answers 404 except the guest's Cancel, so a live bid can always be taken back.
