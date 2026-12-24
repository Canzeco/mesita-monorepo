# How a bid works

A bid is a guest's offer of cash for a place's credit, sent to the places the guest picks, at a bonus fixed by its size. This page covers the offer, the fixed bonus, which places can receive a bid, a place's bids left, the guest taking it back, the expiry cron, the doors and the tables. What happens when a place presses Accept is [Accepting a bid and the charge](accepting.md); the whole lifecycle on one page is [The bid lifecycle](lifecycle.md).

## Why it exists

Buy Credits sells fixed vouchers at a fixed bonus. A bid turns that around: the guest offers a larger prepayment at a larger bonus and the places decide whether to take it. Bids are pull only: a place only ever sees a bid a guest sent to it; Mesita never pushes a bid to a place that was not picked. A bid is a race, so it goes to at least two places.

## The offer

A guest sends one bid with `consumer-bid-send`:

- **The size and its currency.** A bid is in its places' currency and is one of two sizes: the Small Bid and the Big Bid, at the Small and Big voucher prices. In pesos: MX$200 or MX$2,000; in dollars: US$10 or US$100; nothing else, and no bid in any other currency. One table holds them, `BID_AMOUNTS_BY_CURRENCY` in `packages/place-profile/src/lib/bid-amounts.ts` (the Small Bid first), copied byte for byte to `_shared/wallet/bid-amounts.ts` and the phone's `generated/shared/lib/bid-amounts.ts` by `deno task sync-shared`; its SQL twin is `wallet_bid_amounts(currency)`, pinned equal by `bids.test.ts`. The CHECK `wallet_bids_amount_by_currency_check` also admits the amounts sold before (`BID_AMOUNTS_EVER`), so an older row still reads. The body names `currency` (`mxn` or `usd`), the one the guest picked the size in; a body without one is pesos, so an older phone's 20000 is never read as US$200. An amount not in that currency's list answers 400 `bad_body` on `amount_cents` ("A bid is MX$200 or MX$2,000").
- **The places.** From `bid_config.min_places` (2) to `max_places` (20), all different. Fewer answers 400 `too_few_places` with `min_places`; more answers 400 `bad_body` with `max_places`.
- **The card.** A card saved on the guest's own Stripe customer (`card_pm_id`). It is only checked here, never held or charged; a card that is not theirs answers 404 `card_not_found`. Then its bank checks it for MX$0 (`checkCard` in `_shared/wallet/card-check.ts`, a SetupIntent confirmed at once), before any place sees the bid: a refused card answers 409 `card_declined` ("Your card was declined. Use another card."); a bank that wants the guest answers 409 `card_action_required` with the `client_secret`, the phone runs the bank's check and sends the same `request_id` again, and the server reads the result from Stripe. The check proves the card works now, not that the money will be there when a place accepts.
- **Show profile.** `show_profile`, shown as **Show my profile**, "Places accept more often". On, the places see the guest's first name, last initial and photo, and whoever can accept sees [who is bidding](business-app.md#who-is-bidding), which for a guest whose privacy is Private is nothing more; off, they see "Private guest" and nothing more. The guest is told what On shows in How it works.
- **The request id.** One `request_id` per bid. A retry with the same id answers the same bid, so a lost answer never sends two.

Every picked place must be able to take a bid now. The door first checks that each place's Stripe account is charging; then `wallet_bid_open` checks, per place:

- active, in pesos or dollars, and its Payments › Bids switch on (`place_settings.bids`);
- not closed (`places.closed_at` null; see [Closure](../closure/README.md));
- Mesita has not switched its vouchers off (`place_settings.admin_vouchers_off`) and the owner's card payments are on (`place_settings.stripe_payments`): a bid is a card charge for credit.

Any place that fails is named in a 409 `place_unavailable` with its `place_ids`, and nothing is sent. Then each place must have a bid of that size left ([Bids left](#bids-left)): one that has none is named the same way, with `reason: "no_bids_left"` ("Some of these places have no bids of this size left. Pick others.").

**One currency per bid.** The places must all share one currency, and it must be the guest's: a pick in pesos and dollars answers 409 `mixed_currency` ("A bid is in one currency. Pick places that all take the same one."), and places in another currency than the amount's answer 409 `currency_mismatch` with their `currency` ("These places take another currency. Pick the amount again."). Send reads the places' currency before the card's bank is asked, and `wallet_bid_open` decides again; the bid is written in that currency, never a fixed one. Accept charges in the bid's own currency, on the place's account. The fee (5%), the bonuses, the clock and the bonus wait are the same in both currencies. The place-count check runs after the place checks, so one bad place is still refused by name.

**One live bid per guest.** A partial unique index on `wallet_bids (consumer_id)` where the status is `live` or `accepting` holds it. A second send answers 409 `live_bid` with the open bid's id. A guest's own bid already past its time is expired by the send itself, so it never blocks the next one.

**The kill switch.** While `money_config.buying_paused` is on, Send and Accept both answer 409 `paused`.

## The fixed bonus

Each size has its own bonus, and it never moves while the bid is open: +30% on a Small Bid and +40% on a Big Bid (MESITA-7787, 2026-12-24; +50% and +60% before). MX$200 gives MX$260 of credit and MX$2,000 gives MX$2,800; US$10 gives US$13 and US$100 gives US$140. A bid lives 10 minutes: `expires_at` = sent + `life_min`.

The numbers live in the one-row table `bid_config` (`small_bonus_bps` 3000, `big_bonus_bps` 4000, `life_min` 10, `min_places` 2, `max_places` 20), a live config value: a migration changes a number, never a key, since a renamed or dropped key resets it. The size's bonus is copied onto each bid when it is sent, as `start_bps` = `floor_bps` = the bonus and `decay_bps_per_min` = 0, together with its end, so a change to `bid_config` never moves a live bid. `bid_config.start_bps`, `floor_bps`, `decay_bps_per_min` and `hold_min` belong to the falling bonus bids had before MESITA-7662 (2026-12-22); no new bid reads them, and no bid of that model was ever sent in production. One of them still has a reader: `start_bps` is the percent the Bid Bonus button prints (`bidTopPct`), so it is kept equal to `small_bonus_bps` (3000), and a migration that moves one moves the other.

One rule reads a bid's bonus, in two twins: `wallet_bid_bonus_bps` in SQL and `bidBonusBps` in `_shared/wallet/bid-view.ts`. With no fall it answers the same number at every moment. The bonus is paid in whole units of the bid's currency, rounded down (`bidBonusCents` in `bid-amounts.ts`, `floor(x / 100) * 100` on hundredths in `wallet_bid_accept_open`). The price is spendable at once and the bonus 3 hours later (`BID_BONUS_WAIT_SEC` in `_shared/wallet/money.ts`, the voucher's own wait `BONUS_WAIT_SEC`), so the bonus is spent on a later visit, not on the bill already in hand.

## Bids left

Bids have no cap of their own: they share the room vouchers use. A place's room is its balance limit less its outstanding credit (`wallet_bid_place_room`; 0 for a place that is closing or whose Commerce account waits for a signature). Its bids left for a size is the room divided by that size's full credit, price plus bonus, rounded down (`bidsLeftBySize` in `_shared/wallet/bids.ts`): a room of MX$10,000 holds 38 Small or 3 Big. With none left of a size the place cannot be picked for it: `consumer-bids-list` gives each place its `bids_left` `{ small, big }`, `wallet_bid_open` refuses it, and Accept checks the room again (`place_cap`).

## Changing the card

The guest can put another saved card on a live bid with `consumer-bid-card` (`changeBidCard`), without cancelling it. The body carries the bid, the new `card_pm_id` and one `request_id` per change. The order is what protects the bid:

1. the bid must be the guest's, live and before its time (404 `not_found`, 409 `not_live`), so no bank is asked for nothing;
2. the card must be saved on the guest's own customer (404 `card_not_found`);
3. its bank checks it for MX$0, the same check and the same 409 `card_declined` and `card_action_required` answers as Send;
4. only then `wallet_bid_set_card` swaps `card_pm_id`, under the bid's row lock.

Until step 4 the bid keeps its old card, so a refused card changes nothing. Accept takes the same lock and reads the card there: a bid a place is already charging answers `not_live` and keeps its card. The size, the places and the end never move. `consumer-bids-list` and Send give the guest their bid's `card_pm_id`; a place never reads it.

## Taking it back

The guest can cancel a live bid at any time with `consumer-bid-cancel` (`wallet_bid_cancel`, under the bid's row lock). It is never behind the flag. A bid a place is already charging (`accepting`) or that has ended answers 409 `not_live` with its status and a line: "A place is accepting your bid right now." while accepting, "A place already accepted this bid." once accepted, else "This bid already ended." (`notLive` in `_shared/wallet/bid-guest.ts`, also Change card's). A second cancel replays.

## The minute cron

The pg_cron job `expire-bids` runs `wallet_bids_expire()` every minute. In order:

1. an `accepting` bid whose purchase was released place-side (`stripe_error` starting `bid_place:`), or given up unpaid, goes back to `live`, or `expired` past its time;
2. a `live` bid past its time becomes `expired`;
3. a `live` bid whose guest closed their account (the consumer id was set null) becomes `cancelled`;
4. an `accepting` bid whose purchase was paid becomes `accepted`, and its place's answer reads `accepted`;
5. an `accepting` bid whose purchase the guest's card failed loses that place only: back to `live` for the places that have not answered, `failed` when none is left or its time is up ([When the card is refused](accepting.md#when-the-card-is-refused)).

Outside the cron, ending a place's Commerce account takes the place out of every live bid at once; a bid sent only there becomes `expired` ([Terminate a Commerce account](../credit-lines/terminate-a-commerce-account.md)).

## The doors and tables

| Door | Who | What |
| --- | --- | --- |
| `consumer-bid-send` | guest | send one bid |
| `consumer-bid-card` | guest | put another card on a live bid, once its bank approves it |
| `consumer-bid-cancel` | guest | take a live bid back (never flag-gated) |
| `consumer-bids-list` | guest | the rules (`sizes_by_currency`, `life_min`), the places that take a bid now with their `bids_left`, the place names on the guest's bids, the guest's bids, each with its `size` and every place's answer |
| `business-bid-list` | any team member | a place's live bids, history, four numbers and its bids left |
| `business-bid-accept` | the owner, editors and Mesita staff | accept and charge |
| `business-bid-decline` | the owner, editors and Mesita staff | answer Not now |
| `admin-bids-list` | Mesita staff | every bid, each place's answer and the money, for Admin › Activity › Bids; not behind the flag |
| `cron-bid-pushes` | pg_cron | the team's push, and the guest's when a bid ends ([The bid pushes](team-pushes.md)) |

`consumer-bids-list` reads the send rule ahead for Pick places: active, in pesos or dollars (each place carries its `currency`), not closed, Bids on, vouchers not off, card payments on and Stripe charging, nearest first to the phone's rounded point, at most 300 (`BID_PLACES_CAP`). A place with no bid left stays in the list and cannot be picked for that size. A phone built for the falling bonus still reads `start_bps`, `floor_bps`, `decay_bps_per_min` and `hold_min` in the rules, filled from the two fixed bonuses so it still draws; no bid is computed from them.

The place screen's Bid Credits button follows `consumer-place-get`'s `bids` field: true only with the flag on and the place's `place_settings.bids` on (`placeTakesBids` in `_shared/places/place-detail.ts`; a failed read is false). It does not check every Send rule; Send and Accept still do.

The tables `bid_config` (kept by a database reset), `wallet_bids`, `wallet_bid_places` and `wallet_bid_team_pushes` are service role only. The SQL lives in the `*bid*` migrations, from `20270129150000_bids.sql` on; the fixed bid is `20270211140000_fixed_bids.sql`. The tests: `_shared/wallet/bids.test.ts`, `bid-charge.test.ts`, and `bid-team-push.test.ts`.
