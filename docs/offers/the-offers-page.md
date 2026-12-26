# The Offers page

What a guest sees of a place's offers, from the one server answer every surface reads to the phone's Offers page, where the guest picks a voucher and pays. The purchase itself is [Vouchers › Buy Credits](../vouchers/buy-credits.md); the phone's screen code is described in [Mobile app › The money screens](../mobile-app/buy-and-pay-screens.md).

## One offer per place

The server builds one answer per place and guest, `voucherOffer` in `_shared/wallet/vouchers.ts`, and two Edge Functions carry it: `consumer-vouchers-list` (the place's offer alone) and `consumer-place-get` (the place screen, as its `money`). A signed-out caller gets the offer without a balance. It carries:

- `sell`: the vouchers this guest can buy here now; `unavailable`: every other voucher and its reason. Medium, off sale, is in neither.
- `catalog`: per voucher, `price_cents`, `bonus_cents`, `credit_cents` (their sum, so no client adds) and when each part turns spendable (`available_after_sec` 0, `bonus_after_sec` 3 hours).
- `balance`: the guest's Available, Pending, held and spendable credit here, and `next_ready_at`.
- `vouchers_on_sale` and `vouchers_paused`: the one Prepay flag and its reason.
- `preview_voucher` and `preview_order`: which single voucher a card previews.
- `stock`: per voucher, `plenty` or `sold_out` and how many fit in a basket (`max_qty`, at most 5).
- `place_credit`: `{ available_cents, limit_cents }`, what the place can still issue.
- `checkout_copy`: the no-refund and invoice lines, in English and Spanish.

The gate underneath is `moneyState` (`_shared/wallet/money-state.ts`, byte-identical in `packages/place-profile/src/money-state.ts`): it knows the switches and the Stripe account. `vouchersOnSale` then folds in Mesita's buying pause and the place's credit room.

## Why a place does not sell

`vouchers_paused` gives one reason, checked in this order:

| Reason | Meaning |
| --- | --- |
| `off` | No voucher is switched on here: the owner's switches are off, Accept Stripe Payments is off, or Mesita's override is on. |
| `stripe` | A voucher is on, but the place's Stripe account cannot charge in the server's payments mode. |
| `paused` | Mesita's buying pause (`money_config.buying_paused`) is on for every place. |
| `no_line` | The place has no live balance limit: it cannot issue credit yet. |
| `limit` | The cheapest voucher on sale no longer fits the place's available credit. |

The room step is `roomPause` in `_shared/wallet/credit-room.ts`, which decides only `no_line` and `limit`. A room the server could not read is unknown and still sells: the page offers, and the buy door re-checks (409 `place_cap`).

## The words a guest reads

A voucher the guest cannot buy is still drawn, greyed, with one label (`offerLockWord` in `packages/place-profile/src/lib/offers.ts`):

- **Sold out**: its face value is over the place's available credit (or the whole place is at its limit). This is the only meaning of Sold out.
- **Not available**: the owner or Mesita switched it off.
- **Paused for now**: Mesita's buying pause, or Stripe not charging.
- **Not at this place yet**: the place cannot sell at all (`no_line`, or nothing read).

A place that cannot sell (no balance limit, no Stripe account, or no read) sells nothing in lists either: the phone's Buy Credits list keeps its two buttons grey and blocked, **Not available** (Pato, MESITA-7394), and a place card has no Buy Credits button. A place that sells shows a green Buy Credits button, and its card previews one voucher's bonus as a "Prepay +N%" pill: the first voucher on sale in Admin › Pricing' preview order, Big before Small by default.

## The phone's Offers page

`app/place/[id]/offers.tsx`, drawn by `features/place/screens/offers-screen.tsx`, members only:

- **A black header**: Back, the place's photo, its name over the guest's credit here ("Your credit MX$260", with any pending part and when it lands), and an "Offers" pill at the right.
- **The available line**, one thin line naming the place so it is never read as the guest's own credit: "Taquería Orinoco has MX$12,000 left to sell".
<<<<<<< HEAD
- **One green card per voucher**, Small then Big: the size in capitals, then three lines, "Pay MX$2,000", "Get MX$2,000 right now", "Get MX$400 in 3 hours", and at the right a black square with the bonus percent over the word "Bonus". The two Get lines always add up to the server's `credit_cents`; a bonus that lands at once is one Get line.
- **Bid, the third choice** (Pato, 2026-12-23, MESITA-7775), under the vouchers and only where the place takes a bid now: the bids read (`consumer-bids-list`) lists it and it has a bid of some size left (`takesBidNow` in `features/pay/bids.ts`; the route hands the answer in, as the card of credits does). The place read's `bids` is only the flag and the place's switch and never decides, since a bid also needs Stripe charging and a signed Merchant account ([Bids](../bids/overview.md)). It is a blue card, white words, "Bid", "Places compete for you", "The first place to accept gets it.", and the black square with the bonus a bid starts at (`bid_pct`). A tap opens Send a bid (`/pay/bid?placeId=<id>`) with this place already picked, on the first size it still takes a bid of (`seedPlaces` and `seedSize` in `features/pay/bids.ts`); Bid is never the pick and never changes the pay bar.
=======
- **One green card per voucher**, Small then Big: the size in capitals, then three lines, "Pay MX$2,000", "Get MX$2,000 right now", "Get MX$200 in 3 hours", and at the right a black square with the bonus percent over the word "Bonus". The two Get lines always add up to the server's `credit_cents`; a bonus that lands at once is one Get line.
- **Bid, the third choice** (Pato, 2026-12-23, MESITA-7775), under the vouchers and only where the place takes a bid now: the bids read (`consumer-bids-list`) lists it and it has a bid of some size left (`takesBidNow` in `features/pay/bids.ts`; the route hands the answer in, as the card of credits does). The place read's `bids` is only the flag and the place's switch and never decides, since a bid also needs Stripe charging and a signed Merchant account ([Bids](../bids/overview.md)). It is a blue card, white words, "Bid", "Places compete for you", "The first place to accept gets it.", and the black square with the bonus a bid starts at (`bid_pct`). A tap opens Send a bid (`/pay/bid?placeId=<id>`) with this place already picked, on the first size it still takes a bid of (`seedPlaces` and `seedSize` in `features/pay/bids.ts`); Bid is never the pick and never changes the pay bar.
>>>>>>> origin/main
- **The four cases.** Vouchers and bids: Small, Big, then Bid. Vouchers only: Small and Big. **Bids only** (no voucher on sale, none sold out, no Special one once the Special read has answered, and the place takes a bid now): the Bid card alone, with no shut voucher cards, no "left to sell" line, no How it works and no pay bar, since there is no voucher to select. Neither: no button leads here; a saved link draws the two shut cards and the grey bar as before. While the place read is out the page shows its loading state; a failed read shows the Retry line and no Bid card. Until the bids read answers, with the `bids` flag off, on a failed bids read, or at a place with no bid left, there is no Bid card and the vouchers draw as without bids.
- **Picking.** A tap picks a card, one at a time; the picked card has a 3pt ink ring. Big is picked on open, else Small when Big cannot be bought, or the voucher a link asked for. The pick clears after a purchase is seen paid.
- **How many.** Over the Pay button, "2 × Big" with what is usable now and the bonus that lands later, and a minus and plus: 1 to 5 of the picked voucher in one payment, never more than fits in the place's available credit or in what the guest may still hold here (10 Big vouchers of credit, `guest_credit`). A voucher that no longer fits the guest is grey: "Over what you can hold here". Another pick, or a paid purchase, goes back to one.
- **Unavailable cards.** A sold-out card fades its green and its square (never its words), says "Sold out" in the square and sorts last. A card shut at this place is grey, with its reason and a lock.
- **The pay bar**, pinned to the bottom: the green button reads the total, "Pay MX$2,000", and opens the native checkout with the saved card; a solid grey "Select an offer" shows only when nothing can be bought. Under it, the fine print: the place, by name, sells the credits and must honor them, and Mesita does not owe them (also on the checkout itself, MESITA-7246); credit is spent in person, never expires, is not refundable, and the invoice comes from the restaurant.
- **"How it works"** sits under the list.
- **A failed read** keeps the cards, unread and not pickable, with one line and Retry above them, never a whole-screen error.

The web's place screen (`packages/place-profile`) draws the same offer for the guest web, which is browse-only and sends buyers to the app ([Guest web](../guest-web/README.md)).
