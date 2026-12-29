# Buy Credits on the web

> Part of [Vouchers](README.md). The phone's purchase is [Buy Credits: how a purchase runs](buy-credits.md); this page is only what differs.

A guest buys a Small voucher at one place in the browser, on the one-place web app (`rewards.mesita.ai/<place id>`), with a card they type. There is nothing to download. The guest is signed in and owns the purchase at once; buying with no account, on mesita.ai, is [Quick Checkout](quick-checkout.md). It is how the Mesita Mini pilot sells credits from a place's printed QR (Pato, 2026-12-27, MESITA-8064).

**State: the server is built and switched off (MESITA-8078). The page is not built yet (MESITA-8081).** Nothing is sold on the web today.

## When it is on

Two things must hold, both moved by a migration and both Pato's: the flag `place_web_buy` ([Feature flags](../operations/feature-flags.md)), which is the kill switch for every place, and the place's id in `app_config.web_places`, the same list [Pay Bill on the web](../rewards/pay-page.md) and [Quick Checkout](quick-checkout.md) read under their own flags. `_shared/core/web-places.ts` is the one reader; a failed read is off. The list is empty.

## The door

It is the phone's door, `consumer-voucher-buy`, with `channel: "web"` in the body. Every gate of [the buy door](buy-credits.md#the-buy-door) runs the same: the place, the replay, the offer gates, the prices as shown, the daily limit, the place's credit room and the guest's own limit. What differs:

- **The body.** `{ place_id, items, request_id, channel: "web" }`. `channel` is `web` or absent; any other value is 400 `bad_body`, field `channel`. With `channel: "web"`, a saved card (`card_pm_id`), `express` or `origin` is refused by name (400, that field), never ignored: a body that says web never charges a saved card or opens a wallet sheet.
- **Small only.** Any other voucher is 400 `bad_body`, field `items`.
- **Switched on at this place**, checked after the replay: else 404 `not_available`, before any row, limit slot or Stripe call. A purchase already open is answered to its end, so switching a place off never strands a payment.
- **A typed card, confirmed in the browser.** The door opens one PaymentIntent on the place's connected account: card only, no payment method, no confirm, no customer. No card is saved. The answer carries the client secret; the page confirms it with Stripe's own card form, then sends the same body again, and that second call settles. These are express pay's two steps, so the answer has express pay's shape, under `express`, plus `channel: "web"`; once paid it says `pay_with: card`.
- **3-D Secure on every charge**, a Small included, so a stolen card number alone buys nothing.
- **Three declines.** When the bank has declined three charges of one purchase, the next call cancels its PaymentIntent and frees its rows (409 `closed`); the guest starts over, and each new purchase takes a slot of the daily limit. If a charge went through while the cancel ran, it is credited, never failed.
- **Not the wallets' switch.** It never reads `money_config.express_wallets`: emptying that list turns Apple Pay and Google Pay off and leaves the web's card on; filling it does not turn wallets on here.

## What the rows say

A web purchase's rows carry `channel = 'web'`, lead and followers alike (`wallet_open_purchase` writes the lead's on each); a phone purchase's carry null. `pay_source` is `express`, because the browser confirms, and `pay_with` stays null: no wallet paid. `channel` is not `origin`, which says a buy came from the Pay Bill offer.

Everything that reads a purchase reads a web one as an express one:

- **The replay** answers from the row. A web body never finishes a phone purchase, nor a phone tap a web one: either answers 409 `in_progress`. So does a new web buy while the guest's purchase of the same voucher there is still open from the phone.
- **Check my payment** ([what is true](buy-credits.md#a-purchase-still-undecided-what-is-true)) says `not_charged` with `can_finish` while the card form waits, `unknown` while the bank decides.
- **`consumer-voucher-cancel`** cancels it as any other.
- **The settle paths** (the Connect receiver, the cron, the Wallet read) credit it the same way, and the cron cancels one left unpaid past its pay window.
- **Admin** lists it with every other sale and shows no channel yet.

## Stopping it

To stop every place, a migration turns `place_web_buy` off. To stop one place, a migration takes its id out of the list. Both take a merge. The fast stop is the one the phone has: Mesita turns the place's vouchers off, or pauses buying ([Stopping sales](buy-credits.md#stopping-sales)), which stops the phone there too.

The rules are pinned in `_shared/wallet/voucher-card.test.ts`, `_shared/wallet/voucher-buy.test.ts`, `_shared/core/web-places.test.ts` and `tests/database/capacity_kind.test.sql`.
