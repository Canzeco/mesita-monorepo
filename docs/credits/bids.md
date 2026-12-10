# 13. Bids

A guest bids for credits; places compete to accept (MESITA-6542, Bids 1; the charge was settled by the Bids 0 spike, MESITA-6541). Behind the `bids` flag, Off in production. The phone screens are Docs › Apps, [Bid Credits on the phone](../apps/mobile-app-bids.md) (MESITA-6543); the Business screens are Docs › Apps, [B2.6 Bids](../apps/business-app-bids.md) (MESITA-6544), the pushes MESITA-6545. The ticket: Docs › Tickets, [Bid](../tickets/bid.md).

**The place screen's button.** The place read (`consumer-place-get`) answers `bids`: true only with the flag on and the place's `place_settings.bids` on (`placeTakesBids` in `_shared/places/place-detail.ts`; a missing row or a failed read is false, as `wallet_bid_open` reads it). The web and the phone draw Bid Credits only then (MESITA-6568). It does not check pesos, an active place or a charging Stripe account; Send and Accept still do.

**The offer.** MX$200, MX$500 or MX$1,000 (the table's CHECK and `BID_AMOUNTS_CENTS`), to 1 to 10 places the guest picks (`bid_config.max_places`); pull only, Mesita never pushes a bid to a place that was not picked. Each place must be active, in pesos, have its Payments › Bids switch on (`place_settings.bids`, default On) and its Stripe account charging. One live bid per guest (a partial unique index); a bid of theirs past its time expires as they send the next. A retry with the same `request_id` answers the same bid.

**The bonus.** It starts at 100% and falls 2 points a minute, continuously, to a 20% floor: a bid lives 40 minutes (`expires_at`). The numbers live in `bid_config` (`start_bps` 10000, `floor_bps` 2000, `decay_bps_per_min` 200), copied onto each bid when it is sent, so a change never moves a live bid. `wallet_bid_bonus_bps` (SQL) and `bidBonusBps` (`_shared/wallet/bids.ts`) are the one rule. The bonus is read at the moment a place accepts and paid in whole pesos, rounded down. Example: MX$1,000 accepted at 70.42% → credit MX$1,704; the place receives MX$950 (95%, Mesita keeps 5%); the MX$704 bonus lands 3 hours later (`BONUS_WAIT_SEC`).

**Show profile.** `show_profile` ("Makes places more likely to accept"): the places see the guest's first name, last initial and photo; otherwise "Private guest".

**Accept.** By hand only, by the place's owner (`business-bid-accept`); any member sees the list (`business-bid-list`: `scope` "live" or "full", Live now and History by a `(created_at, id)` cursor, the four numbers, and per bid `place_cents`, `give_cents`, `fits`, `places_count` and the `timeline`; the old flat `bids` array is gone, MESITA-6544). In order:

1. `wallet_bid_accept_open`, under the bid's row lock: the bid is live, before its time, sent to this place. The bonus is fixed now. It opens a `wallet_purchases` row (`voucher = 'bid'`, `request_id` = the bid) through `wallet_open_purchase`, which refuses with `place_cap` unless the place's room holds the full credit (price + bonus). The bid reads `accepting`; every other place is refused `taken` and reads "Taken by another place".
2. The guest's saved card is charged off-session as a direct charge on the place's account (`_shared/wallet/bid-charge.ts`, idempotency key `bid-accept-pi:<bid_id>`). No hold is placed at send; the card is only checked to be saved on the guest's customer.
3. Only after the charge succeeds is the bid `accepted` and the credit written (paid part now, bonus 3 hours later). A decline, or a bank check the absent guest cannot pass, fails the bid: the place reads "The guest's card was declined. This bid is closed." No place ever reads a win that was not paid. A charge still processing answers 202; the webhook settles the purchase and the minute cron settles the bid.

**The cron.** `expire-bids` runs `wallet_bids_expire()` every minute: a live bid past its time becomes `expired`; a live bid whose guest closed their account becomes `cancelled`; an `accepting` bid whose purchase was paid becomes `accepted`, and one whose purchase failed becomes `failed`.

**Cancel.** The guest can take back a live bid (`consumer-bid-cancel`, never flag-gated); not one a place is charging.

**The doors.** `consumer-bid-send`, `consumer-bid-cancel`, `consumer-bids-list`, `business-bid-list`, `business-bid-accept`. `consumer-bids-list` also answers the places that take a bid now (the send rule read ahead, nearest first to the phone's rounded point, with each place's pin and whether the guest liked it) and the names of the places on the guest's bids, for the phone's Pick places and Tickets › Bids (MESITA-6543; Docs › Apps, [Bid Credits on the phone](../apps/mobile-app-bids.md)). The test guest can send none. Tables `bid_config` (kept by a reset), `wallet_bids`, `wallet_bid_places`: service role only.

**Not yet.** The guest is not pushed when the charge fails (MESITA-6545). Bid purchases also appear among the guest's voucher purchases until the Bids screens filter them.
