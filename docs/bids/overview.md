# How a bid works

A bid is a guest's offer of cash for a place's credit, sent to the places the guest picks, with a bonus that falls while it waits. This page covers the offer, the falling bonus, which places can receive a bid, the guest taking it back, the expiry cron, the doors and the tables. What happens when a place presses Accept is [Accepting a bid and the charge](accepting.md); the whole lifecycle on one page is [The bid lifecycle](lifecycle.md).

## Why it exists

Buy Credits sells fixed vouchers at a fixed bonus. A bid turns that around: the guest says how much they want to spend and the places decide whether the bonus on offer is worth it. Bids are pull only: a place only ever sees a bid a guest sent to it; Mesita never pushes a bid to a place that was not picked. A bid is a race, so it goes to at least two places.

## The offer

A guest sends one bid with `consumer-bid-send`:

- **The amount and its currency** (MESITA-6773). A bid is in its places' currency. In pesos: MX$200, MX$500 or MX$1,000; in dollars: US$20, US$50, US$100, US$200 or US$500; nothing else, and no bid in any other currency. One table holds them, `BID_AMOUNTS_BY_CURRENCY` in `packages/place-profile/src/lib/bid-amounts.ts`, copied byte for byte to `_shared/wallet/bid-amounts.ts` and the phone's `generated/shared/lib/bid-amounts.ts` by `deno task sync-shared`; its SQL twins are `wallet_bid_amounts(currency)` and the CHECK `wallet_bids_amount_by_currency_check` (`20270201030000_bids_by_currency.sql`), pinned equal by `bids.test.ts`. The body names `currency` (`mxn` or `usd`), the one the guest picked the amount in; a body without one is pesos, so an older phone's 20000 is never read as US$200. An amount not in that currency's list answers 400 `bad_body` on `amount_cents`.
- **The places.** From `bid_config.min_places` (2) to `max_places` (10), all different. Fewer answers 400 `too_few_places` with `min_places`; more answers 400 `bad_body` with `max_places`.
- **The card.** A card saved on the guest's own Stripe customer (`card_pm_id`). It is only checked here, never held or charged; a card that is not theirs answers 404 `card_not_found`. Then its bank checks it for MX$0 (`checkCard` in `_shared/wallet/card-check.ts`, a SetupIntent confirmed at once), before any place sees the bid: a refused card answers 409 `card_declined` ("Your card was declined. Use another card."); a bank that wants the guest answers 409 `card_action_required` with the `client_secret`, the phone runs the bank's check and sends the same `request_id` again, and the server reads the result from Stripe. The check proves the card works now, not that the money will be there when a place accepts.
- **Show profile.** `show_profile`, shown as "Makes places more likely to accept". On, the places see the guest's first name, last initial and photo; off, they see "Private guest".
- **The request id.** One `request_id` per bid. A retry with the same id answers the same bid, so a lost answer never sends two.

Every picked place must be able to take a bid now. The door first checks that each place's Stripe account is charging; then `wallet_bid_open` checks, per place:

- active, in pesos or dollars, and its Payments › Bids switch on (`place_settings.bids`);
- not closed (`places.closed_at` null; see [Closure](../closure/README.md));
- Mesita has not switched its vouchers off (`place_settings.admin_vouchers_off`) and the owner's card payments are on (`place_settings.stripe_payments`): a bid is a card charge for credit;
- no unpaid Mesita fee: no `failed` or `no_card` row in `place_bid_fee_charges` ([Mesita's 10% fee on bids](mesitas-fee.md)).

Any place that fails is named in a 409 `place_unavailable` with its `place_ids`, and nothing is sent.

**One currency per bid.** The places must all share one currency, and it must be the guest's: a pick in pesos and dollars answers 409 `mixed_currency` ("A bid is in one currency. Pick places that all take the same one."), and places in another currency than the amount's answer 409 `currency_mismatch` with their `currency` ("These places take another currency. Pick the amount again."). Send reads the places' currency before the card's bank is asked, and `wallet_bid_open` decides again; the bid is written in that currency, never a fixed one. Accept charges in the bid's own currency, on the place's account. The fee (10%), the clock and the bonus wait are the same in both currencies. The place-count check runs after the place checks, so one bad place is still refused by name.

**One live bid per guest.** A partial unique index on `wallet_bids (consumer_id)` where the status is `live` or `accepting` holds it. A second send answers 409 `live_bid` with the open bid's id. A guest's own bid already past its time is expired by the send itself, so it never blocks the next one.

**The kill switch.** While `money_config.buying_paused` is on, Send and Accept both answer 409 `paused`.

## The falling bonus

The bonus starts at 50% and falls two points a minute, continuously, to 20% at minute 15, then stays at 20% until the hour is up (MESITA-6777). A bid lives 1 hour: `expires_at` = sent + (start − floor) / fall + hold, 15 minutes of fall plus a hold at the floor (`hold_min`) of 45. The guest reads "The bonus drops 2% every minute down to 20%, then stays there for 45 minutes"; a place's row reads "20% · lowest" once the bonus stops falling, with its clock still running.

The numbers live in the one-row table `bid_config` (`start_bps`, `floor_bps`, `decay_bps_per_min`, `hold_min`, `min_places`, `max_places`), a live config value: a migration changes a number, never a key, since a renamed or dropped key resets it (the hour is `20270131193000_bid_one_hour.sql`). The start, floor and fall are copied onto each bid when it is sent, together with its end, so a change to `bid_config` never moves a live bid. A 50% start, not 100%, keeps the money from going only to the places most hungry for cash.

One rule computes the bonus at any moment, in two twins: `wallet_bid_bonus_bps` in SQL and `bidBonusBps` in `_shared/wallet/bids.ts`. The bonus is fixed at the moment a place accepts and paid in whole units of its currency, rounded down: whole pesos or whole dollars (`bidBonusCents` in `bid-amounts.ts`, `floor(x / 100) * 100` on hundredths in `wallet_bid_accept_open`). Example: MX$1,000 accepted at 35.21% gives MX$1,352 of credit: MX$1,000 now and MX$352 bonus 1 hour later (`BID_BONUS_WAIT_SEC`); US$50 accepted at 41% gives US$70: US$50 now and US$20 bonus, not US$20.50. A voucher's bonus waits 3 hours; a bid's waits 1, so a guest who bids before sitting down uses it on that meal, while a guest with the bill already in hand has no reason to bid to cut it.

## Changing the card

The guest can put another saved card on a live bid with `consumer-bid-card` (`changeBidCard`), without cancelling it. The body carries the bid, the new `card_pm_id` and one `request_id` per change. The order is what protects the bid:

1. the bid must be the guest's, live and before its time (404 `not_found`, 409 `not_live`), so no bank is asked for nothing;
2. the card must be saved on the guest's own customer (404 `card_not_found`);
3. its bank checks it for MX$0, the same check and the same 409 `card_declined` and `card_action_required` answers as Send;
4. only then `wallet_bid_set_card` swaps `card_pm_id`, under the bid's row lock.

Until step 4 the bid keeps its old card, so a refused card changes nothing. Accept takes the same lock and reads the card there: a bid a place is already charging answers `not_live` and keeps its card. The bonus, the places and the end never move. `consumer-bids-list` and Send give the guest their bid's `card_pm_id`; a place never reads it.

## Taking it back

The guest can cancel a live bid at any time with `consumer-bid-cancel` (`wallet_bid_cancel`, under the bid's row lock). It is never behind the flag. A bid a place is already charging (`accepting`) or that has ended answers 409 `not_live` with its status and a line: "A place is accepting your bid right now." while accepting, "A place already accepted this bid." once accepted, else "This bid already ended." (`notLive` in `_shared/wallet/bids.ts`, also Change card's). A second cancel replays.

## The minute cron

The pg_cron job `expire-bids` runs `wallet_bids_expire()` every minute. In order:

1. an `accepting` bid whose purchase was released place-side (`stripe_error` starting `bid_place:`) goes back to `live`, or `expired` past its time;
2. a `live` bid past its time becomes `expired`;
3. a `live` bid whose guest closed their account (the consumer id was set null) becomes `cancelled`;
4. an `accepting` bid whose purchase was paid becomes `accepted`; one whose purchase failed or expired becomes `failed`.

## The doors and tables

| Door | Who | What |
| --- | --- | --- |
| `consumer-bid-send` | guest | send one bid |
| `consumer-bid-card` | guest | put another card on a live bid, once its bank approves it |
| `consumer-bid-cancel` | guest | take a live bid back (never flag-gated) |
| `consumer-bids-list` | guest | the rules, the places that take a bid now, the place names on the guest's bids, the guest's bids |
| `business-bid-list` | any team member | a place's live bids, history and four numbers |
| `business-bid-accept` | the owner (and Mesita staff) | accept and charge |
| `cron-bid-pushes` | pg_cron | the team's pushes, and the guest's when a bid ends ([The bid pushes](team-pushes.md)) |

`consumer-bids-list` reads the send rule ahead for Pick places: active, in pesos or dollars (each place carries its `currency`), not closed, Bids on, vouchers not off, card payments on and Stripe charging, nearest first to the phone's rounded point, at most 300 (`BID_PLACES_CAP`). It does not read the fee pause, so a place paused for an unpaid fee can be listed and is then refused at Send.

The place screen's Bid Credits button follows `consumer-place-get`'s `bids` field: true only with the flag on, the place's `place_settings.bids` on and no unpaid fee (`placeTakesBids` in `_shared/places/place-detail.ts`; a failed read is false). It does not check every Send rule; Send and Accept still do.

The tables `bid_config` (kept by a database reset), `wallet_bids`, `wallet_bid_places` and `wallet_bid_team_pushes` are service role only. The SQL lives in the `*bid*` migrations, from `20270129150000_bids.sql` on. The tests: `_shared/wallet/bids.test.ts`, `bid-charge.test.ts`, `bid-team-push.test.ts` and `bid-fee.test.ts`.
