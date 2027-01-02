# Accepting a bid and the charge

> **Not in the MVP** (MESITA-8235): bids are [switched off](launching-bids.md). This is how they work when on.

A place accepts a bid by hand, and only its owner or an editor can: an Accept takes a guest's money, gives 30% or 40% of the price again as bonus credit, and cannot be undone. A place that does not want a bid answers Not now instead ([Not now](#not-now)).

## Who accepts

The place's owner, its editors, and Mesita staff (`canEdit` in `_shared/business/place-access.ts`, staff first even on a seat of their own). A viewer reads the whole list but `business-bid-accept` answers them 403 `viewer_only`, "Viewers can't accept a bid." (`VIEWER_REFUSED_LINE` in `_shared/wallet/bid-accept.ts`), before anything else is read. `business-bid-list` answers `can_accept` for the caller by the same rule, so the apps never offer a press the server refuses: a viewer sees Accept greyed with "Viewers can't accept." and the clock still running, so they can call the owner ([Bids on the Business side](business-app.md)). Not now (`business-bid-decline`) is open to the same people and refuses a viewer the same way. Only the members who can accept are pushed about a bid ([The bid pushes](team-pushes.md)).

## The Accept

The Accept locks the bid, opens a purchase row, charges the guest's saved card off-session on the place's own Stripe account, and only then marks the bid won. No place ever reads a win that was not paid. The rule that decides everything below: a refusal by the guest's card ends that place's Accept and takes that place out of the bid, which stays open for the places that have not answered; a refusal by the place's own side, or an Accept that never finished, puts the bid back to live for every place, that one included. A `failed` bid means one thing: Stripe answered `card_error` (the bank declined, or asked for a check the absent guest cannot pass) and no place was left to try.

## The steps

`acceptBid` in `_shared/wallet/bid-accept.ts` runs, in order:

1. **Gates.** The `bids` flag (404 `not_available`), the money kill switch `money_config.buying_paused` (409 `paused`), Stripe configured (503), the bid exists in this mode (404 `not_found`), and the place's Stripe account is charging (409 `needs_stripe`, "Finish connecting Stripe before accepting bids.").
2. **Open** (`wallet_bid_accept_open`, under the bid's row lock). The bid must be live, before its time, and sent to this place, and the place must not have answered it already: 409 `passed` ("You passed on this bid.") after its own Not now, `card_declined` after the guest's bank refused the card there. The place must not be closed, its vouchers not switched off by Mesita and its card payments on; that read happens under the place's purchase lock, so a closure in flight lands first. Otherwise it answers `place_off`, "This place can't accept bids right now.", and nothing opens. A bid accepted before a closure goes through the closure refund like any voucher. Then:
   - the bonus is the bid's own, fixed by its size (`wallet_bid_bonus_bps`), in whole units of the bid's currency (pesos or dollars) rounded down; a bid in a currency bids are off in answers `currency_mismatch`;
   - Mesita's fee is written on the row as 5% of the price (`application_fee_cents`), which the charge then carries to Mesita ([Mesita's fee on bids](mesitas-fee.md));
   - `wallet_open_purchase` opens a `wallet_purchases` row (`voucher = 'bid'`, `pay_source` card), and refuses `place_cap` unless the place's credit room holds the full credit, price plus bonus, and `guest_cap` when the guest would hold more than 10 Big vouchers of credit there;
   - the bid reads `accepting`, naming the place, the bonus and the purchase. Every other place is now refused `taken`, "Taken by another place".
3. **Charge** (`chargeBidPurchase` in `_shared/wallet/bid-charge.ts`, below).
4. **Close** (`wallet_bid_accept_close`). Only after the charge succeeded is the bid `accepted` and the credit written: the price spendable now, the bonus 3 hours later, and the place's answer reads `accepted`. A card decline ends this place's Accept ([When the card is refused](#when-the-card-is-refused)). A charge still processing answers 202 `processing`; the Stripe webhook or the settle cron settles the purchase and the minute cron settles the bid.

The same place pressing Accept again replays: one PaymentIntent, one win. A second place's press while the first is charging answers `taken`; the same place's twin press answers `in_progress`.

## The charge

No hold is placed when the bid is sent. At Accept the server charges the winning place's own connected account, the same direct charge a voucher uses; the restaurant is merchant of record. With `money_config.collect_fee` on, the PaymentIntent carries Mesita's 5% as its application fee and the row is marked `application_fee` before it is created; off (today), it carries none ([Mesita's fee on bids](mesitas-fee.md)). The Accept window says which: `business-bid-list` answers `fee_cents` and `place_cents` by the same switch, so with it off the place reads the whole price as its own and no 5% ([What the place reads](mesitas-fee.md#what-the-place-reads)).

The card was already checked with its bank when the guest sent the bid ([The card](overview.md)), so a decline here is mostly a card that has no money left or changed since.

1. **First charge only: the card must still be the guest's.** If the saved card is gone, the purchase fails `bid_card_missing`, this place's Accept ends as for a refused card (code `card_missing`), and Stripe is never called. A row that already names a PaymentIntent is never judged by the card: it is read on Stripe. So a guest who removes the card after a confirmed charge (the first press died, or Stripe answered processing) still has a paid, accepted bid.
2. **Clone** the card from the guest's platform customer to the place's account.
3. **Create** the PaymentIntent there **unconfirmed** and store it on the row (`opening` → `open`). Every PaymentIntent that can ever succeed has a row that names it, so the webhook, the cron and the wallet read can settle it by PaymentIntent (metadata `mesita_kind: wallet_voucher`, `purchase_id`, `bid_id`, amounts).
4. **Confirm** with `off_session: true`. The guest is not there: a bank that asks for a check (`requires_action`) counts as a failure, never a step handed to the place.

Where the PaymentIntent lands: `succeeded` credits the row; `processing` is left to the settle paths; anything else cancels the PaymentIntent and fails the row `card_declined:<code>`.

**Idempotency.** Every Stripe call carries a key named after the purchase row: `bid-accept-clone:<purchase_id>`, `bid-accept-pi:<purchase_id>`, `bid-accept-confirm:<purchase_id>`. Two presses on one row make one clone, one PaymentIntent and one confirm. A twin request still talking to Stripe answers `in_progress`. A throw (Stripe unreachable) leaves the row as it is; the next press replays it, and the settle cron frees a row still unpaid after 2 minutes ([An Accept that never finishes](accept-timeout.md)). A press that finds the PaymentIntent created but never confirmed confirms it under the same key.

## Not now

A place that does not want a bid answers **Not now** with `business-bid-decline` (`{ place_id, bid_id }` → `{ ok: true, status: "not_now" }`; the owner, an editor or Mesita staff, as Accept; behind the flag). `wallet_bid_decline` writes the place's answer under the bid's row lock, with who pressed it (`answered_by`). It is final for that place on that bid: the bid leaves its live list and a later Accept answers 409 `passed`. The bid stays open for the others. When no place is left without an answer, the bid ends at once as `expired` with `failure_code = 'no_place_left'`, so the guest does not wait out the clock. A second press replays; a bid another place is charging answers `taken`, one past its time `expired`.

## When the card is refused

The guest's bank refuses the card at a place's Accept (`card_error`, a bank check nobody is there to pass, or the saved card is gone). Nothing was charged. `wallet_bid_accept_close`, and the minute cron for a purchase that failed without it, call `internal.wallet_bid_card_declined` under the bid's row lock:

1. That place's answer becomes `card_declined`. It is out of the bid: the same card is not charged there twice, and a later Accept there answers `card_declined`. The place reads "The guest's card was declined. Nothing was charged, and this bid is closed for your place."
2. While the bid's time is not up and another place has not answered, the bid goes back to `live` with no place, bonus or purchase. The guest reads "Your card was declined at a place. You can change the card for the others." and can put another card on the bid ([Changing the card](overview.md#changing-the-card)). No push is sent.
3. Otherwise the bid is `failed`: the guest gets the `bid_ended` row and its push ([The bid pushes](team-pushes.md)).

## A refusal on the place's side

Some refusals are not the guest's fault: a 4xx from the place's own Stripe account that is not a card error (the account is restricted, a capability is off, or it was disconnected while Mesita's stored snapshot still read charging), or Mesita's own abort before confirming (`pi_write`: the PaymentIntent could not be stored on the row; `fee_moved`: the fee no longer matched the row). Then:

1. `chargeBidPurchase` answers `place_refused`. It cancels any PaymentIntent the row names, then releases the row with a `stripe_error` starting `bid_place:` (`PLACE_SIDE`). A refused confirm first reads the PaymentIntent: one that already took the money is credited, never released.
2. `acceptBid` calls `wallet_bid_accept_release`. Under the bid's lock, only for the accepting place and only while its purchase is failed, never paid and released `bid_place:*`, it puts the bid back to `live` (or `expired` past its time) with no place, bonus or purchase.
3. Every place the bid was sent to can accept it again, this one included. The next Accept opens a new purchase row under a fresh request id, so it never replays the refused call.

The place reads about its own side: `needs_stripe`, "Finish connecting Stripe before accepting bids.", for a Stripe refusal; `try_again`, "This Accept didn't go through and nothing was charged. The bid is still open: try again.", for Mesita's abort. If the release finds the row still open (a twin press named a PaymentIntent meanwhile), the place reads `in_progress` and that press decides. If the bid already moved on, the place reads where it stands now (expired, taken and so on).

`wallet_bid_accept_close` takes the press's purchase id and moves the bid only while the bid still names that purchase. A stale press replaying a released row can never fail, or win, a bid that went back to live and was taken on another purchase. The minute cron also returns a bid released place-side to live, so a press that died after the release still frees the bid.

## An Accept that never finishes

An Accept is one request. If the server dies between opening the purchase and Stripe's answer, the settle cron frees the bid 2 to 7 minutes later, back to live, or expired past its time: [An Accept that never finishes](accept-timeout.md).

## Refusals of Accept

All are English sentences from the server that Business on the web and the phone show as answered: 404 `not_found` · 409 `needs_stripe`, `taken`, `expired`, `cancelled`, `failed`, `passed` ("You passed on this bid."), `needs_agreement` (a signature on the Partner account is missing), `place_off`, `place_cap` ("Your balance limit has no room for this bid right now."), `guest_cap` ("This guest can't hold more credit at your place right now."; the bid stays live), `card_declined` ("The guest's card was declined. Nothing was charged, and this bid is closed for your place."), `try_again`, `in_progress`, `paused` · 403 `viewer_only` ("Viewers can't accept a bid.") · 503 when payments are not configured.

## Code

`supabase/supabase/functions/business-bid-accept/index.ts`, `business-bid-decline/index.ts`, `_shared/wallet/bid-accept.ts` (`acceptBid`, `declineBid`, `acceptRefusal`, `VIEWER_REFUSED_LINE`), `_shared/wallet/bid-charge.ts`, and the SQL `wallet_bid_accept_open`, `wallet_bid_accept_release`, `wallet_bid_accept_close` `wallet_bid_decline`, `internal.wallet_bid_card_declined` and `wallet_bids_expire` (latest in `20270211140000_fixed_bids.sql`; the release in `20270130061537_bid_place_side_release.sql`), and the settle cron's bid timeout in `_shared/bills/settle-cron.ts`. Tests: `business-owner-only.test.ts` (a viewer is refused before any work, in these words), `bid-charge.test.ts`, `bids.test.ts`, `settle-cron.test.ts`, `tests/database/bid_place_release.test.sql` and `tests/database/bid_accept_timeout.test.sql`.
