# Why bids are off, and how to open them

Bids are built end to end and switched off. Pato returned them to the MVP on 2026-12-21 ("return bids system"), which ended the Coming soon promo (MESITA-7224) on the phone (MESITA-7599). This page says why, what is on today, the whole system in one read, and what opening bids takes. Its place among the systems that wait is [Future › Bids](../future/bids.md).

## Why they wait

A bid is a race, so it needs several places near the guest that watch their phones and answer within the hour. At launch there are few places, so most bids would expire with no answer and the guest would not try again. Vouchers already bring a place prepaid money with nobody having to accept.

Open them in one city first, once about 20 places there sell vouchers and answer a push quickly. The 20 is a judgement, not a measurement.

## What a guest sees today

- **Pay** shows no Bid Credits tile while the flag is off; with it on the tile opens Send a bid (`/pay/bid`). No place profile shows Bid Credits while the flag is off.
- **Tell me when it's ready** is gone with the Coming soon page (MESITA-7599). The guests who pressed it while it stood are in `bid_interest`.
- **Places see nothing about bids**: no menu row, no push, no promo.

## Who wants bids

`bid_interest` holds one row per guest who pressed the button: `consumer_id`, `created_at`, and `told_at` once they were told bids are open. `consumer-bid-interest-get` answers whether the caller is in it, `consumer-bid-interest-save` adds them once; neither is behind the `bids` flag. The code is `_shared/wallet/bid-interest.ts`. The table is service role only, a closed account's row is deleted with it, and a database reset empties it.

No screen shows the count. An agent reads it, without the test guest:

```sql
select count(*)
  from bid_interest i
  join consumers c on c.id = i.consumer_id
 where not c.is_test_guest;
```

Nothing is sent by itself when bids open. Telling these guests is a step of the launch, below.

## Telling them

`admin-bid-interest-notify` tells them, once (MESITA-7598). It is built and has never been run: an admin calls it after the `bids` flag is on, and while the flag is off it answers 409 `bids_off` and writes nothing. No app calls it.

- **What a guest gets.** One Me › Notifications row, kind `bids_open`, and its push: Mesita over "Bid Credits are here. Send your first bid." ("Ya llegaron los Bid Credits. Envía tu primera oferta."). The push goes to the guest's Mesita installs through the one sender, under its own switch `bids_open` ([Push switches](../notifications/switches.md)); its data is only `{ kind: "bids_open" }`.
- **Once.** SQL `bid_interest_tell` locks up to 500 guests not yet told, writes each one's row and stamps `bid_interest.told_at` in one step; a told guest is never returned again, and an index allows one `bids_open` row per guest. A second run tells nobody and sends nothing. The push is keyed by the row's claim, like every push.
- **Many guests.** It answers `{ told, offered, more }`; `more` is true when a full batch of 500 went out, so run it again until it is false.
- **A guest with no phone yet** keeps the row and gets no push: there is no catch-up for `bids_open` when a device registers.
- **The phone does not draw the row yet.** Me › Notifications shows only the kinds it knows (`SHOWN` in `apps/mobile/shared/src/features/notifications/api.ts`), and `bids_open` is not one: until the phone learns it, the push arrives and the row stays hidden. Teach the phone before running it.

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

## What opening bids takes

Check first, because a bid fails without them:

1. **Pushes reach phones.** A place has an hour to answer and learns of a bid only by push. On 2026-12-17 no phone had a registered push token.
2. **Places can be charged into.** A bid goes only to a place with Commerce on, its Stripe account charging, card payments on and its Bids switch on (`place_settings.bids`, on by default).
3. **Enough places in that city.** See above. The switch is for everyone: `bids` has no per-city setting, so opening one city only means building that gate, or turning off `place_settings.bids` at the places elsewhere.
4. **The fee.** Decide whether Mesita's 10% is collected from the first bid (`money_config.collect_fee`). If not, first make the Bids pages follow the switch: `place_cents` and the Accept window always take the 10% off.

Then, in this order:

1. A migration sets `feature_flags.bids` to true ([Feature flags](../operations/feature-flags.md)). It is real money, so it waits for Pato.
2. Both phone apps get a new build that has no Coming soon page (MESITA-7599 removed it). The tile then shows and opens Send a bid, and place profiles draw Bid Credits by themselves.
3. The guest landing stops saying Coming soon (MESITA-7600, merged together with the switch).
4. The guests in `bid_interest` are told: an admin runs `admin-bid-interest-notify` until `more` is false ([Telling them](#telling-them)).
5. The two `consumer-bid-interest-*` functions and the table are deleted (the phone's page went in MESITA-7599).

To close them again, set the flag to false. Every bid door answers 404 except the guest's Cancel, so a live bid can always be taken back.
