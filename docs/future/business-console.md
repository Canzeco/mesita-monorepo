# Mesita Business, what is still to build

**State: the menu is built; what is below is not, unless it says so.** What Mesita Business is today, with its menu row by row, is in [Business app](../business-app/README.md#the-menu). This file is what is left of the plan (Pato, 2026-12-26, MESITA-8033; the menu of 2026-12-30, MESITA-8162).

Where this plan and the backend refactor disagree, this plan wins (Pato, 2026-12-26): it is the product a person sees.

## Coming soon pages

- **Google.** Vouchers and a Reserve button on the place's Google profile: [Google](../business-app/google.md#later).
- **Developers.** Mesita's MCP and API, so a place connects to Claude and its own tools: [Business API, MCP and POS integration](business-api-and-pos.md).

## Activity

- **Notifications.** A page of its own for what was sent to guests: each one, how many it reached.
- **Payouts to a card.** Payouts lists money sent to the place's bank; the plan adds its card.

## Capital

Partner › Capital is where a place sees and asks for **Growth capacity**: how much Mesita may pay it ahead. Today the page says Mesita Capital isn't available yet, unless the server sends it ([Payments](../business-app/payments.md#mesita-capital)).

The two capacities are two numbers, each apart from the other. Growth capacity is the limit of Mesita Capital, which is one line at one price (Pato, 2026-12-27, MESITA-8084), and it is zero for every place until Mesita Capital opens. Mesita buys at 2x1: it pays half the menu price, and resells what it bought as the same vouchers the place sells, at the same bonus (MESITA-8085). No voucher is called Special. Mesita Capital is optional: a place that does not want those terms does not take it, and keeps everything else. The line is written out in [Selling what Mesita Capital bought](mesita-capital.md#one-line-at-2x1).

Only Growth capacity is Mesita's money. Prepaid capacity caps what the place owes its own guests.

It starts by hand and stays by hand: the place asks, Mesita pays. The advance is taken by the place's Stripe account, never by a card. There is no switch to pause selling and no selling hours: the capacities are the only limits.

## The prices

Set by Pato on 2026-12-26 (MESITA-8044). The first row is live since MESITA-8046 and moved in MESITA-8092: the three vouchers a place sells give 5%, 10% and 20% today ([Vouchers](../vouchers/README.md)). The second row is the plan.

| | Guest's bonus, Small | Guest's bonus, Big | Mesita buys at |
|---|---|---|---|
| Voucher the place sold | 5% | 20% | Nothing: the place sells it |
| The same voucher, from Mesita Capital | The same | The same | 50% off (2x1) |

One list, two sellers. A guest sees one voucher list at a place. While Mesita holds unsold credit there, the purchase comes out of Mesita's stock and Mesita is the seller; when it runs out, the place sells its own again. The place repays Mesita in food only, never in money.

Mesita's 5% fee on each sale does not change. The bonus is small on purpose: the place brings its own guests to Mesita, so a small bonus that brings them back is easy for it to accept. If few guests prepay before they arrive, 10% and 20% is the next thing to try.

## Card

Partner › Card: Mesita Business cards, physical cards for the place's own money. They are not the Loyalty Card, the digital card a guest holds, and they are not part of Capital. One or more per place, since a place can have several owners.

- **What reaches it.** All the place's money, prepayments and Capital alike. What is spent with the card is the card's own activity.
- **How it refills** (Pato, 2026-12-30, MESITA-8162). By payouts from the place's own Stripe account to the card. Mesita's part ends at the payout: it never holds the money.

It is not built, and it needs a company that issues cards. The page says it isn't available yet and names no issuer.

## Rules that change with it

- **One QR.** A guest shows one QR, the Pay Bill one.
- **The bonus.** A small bonus on every prepayment, to bring the guest back; the bigger voucher gives double. The numbers are in The prices, above.

## Open questions

- **Who issues the cards,** and whether a card can be funded from the place's Stripe balance the same day.
- **How big the first Mesita Capital purchase at a place is,** now that no smaller line comes before it.

## What is left, in order

Each step is one change that can be undone. The names and the menu, one page for bills, the end of the Loyalty pages (MESITA-8190) and the one QR are done.

1. Mesita Capital's capacity. Waits on Mesita Capital.
2. Google and Developers.
3. Card. Waits on an issuer.
