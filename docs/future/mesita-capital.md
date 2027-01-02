# Selling what Mesita Capital bought

**State: planned, not built.** Mesita can record what it paid a place ([Mesita Capital](../credit-lines/mesita-capital.md), built and off), and nothing sells that credit to guests. This is the plan. An earlier build sold it as a voucher of its own, Special; it was deleted on 2027-01-02, never switched on (MESITA-8250).

## One line, at 2x1

Set by Pato on 2026-12-27 (MESITA-8084, MESITA-8085). Mesita Capital is one line at one price: Mesita pays 1 and receives 2 in the place's food and drinks. It is optional: a place that does not want those terms does not take it. This is the plan; nothing of the sale is built.

| | Mesita Capital |
|---|---|
| Mesita buys the place's credit at | 50% off (2x1) |
| Resold to guests as | The same vouchers the place sells |
| Guest's bonus | The same as the place's own vouchers |
| The seller | Mesita, on its own Stripe account |
| The place pays Mesita back | In food only |
| How it starts | By hand, always |

- **No Special voucher for guests** (2026-12-27, MESITA-8085). A guest sees one voucher list at a place, with one bonus for each size, whether the credit is the place's or Mesita's. The plan before this resold Mesita's credit as a Special voucher at +30% and +40%.
- **Mesita's stock sells first.** While Mesita holds unsold credit at a place, a guest's purchase comes out of it. The place's own sales start again when it runs out.
- **Two sellers behind one button.** Mesita is the merchant of record on what it bought: the charge is on Mesita's Stripe account and all of it is Mesita's. On the place's own vouchers the place is the seller and Mesita takes its 5%. The guest holds the same credit either way; the card statement and the invoice name the seller.
- **The place repays in food only.** No money goes back to Mesita: what the place owes falls as guests spend the credit.
- **No refunds, as on every voucher.** Credit is not refundable. On its own stock Mesita answers the bank disputes; the place answers its own.
- **Mesita buys credit, not money.** One purchase is one bag of the place's credit, and the place invoices Mesita for it. This is route A of [Money](../diagrams/money.md#what-is-proposed). Who must invoice the guest waits on the tax adviser (MESITA-8050).
- **It has its own agreement,** with the owner's personal guarantee; the base Partner agreement has none. This waits on the lawyer (MESITA-8057).
- **A bigger bonus is a setting, not a product.** Mesita may raise the bonus at one place when its stock there does not sell.
- **Advance is gone** (2026-12-27, MESITA-8084): a weekly line, bought at 20% off, planned on 2026-12-26 and never built.

**What it needs.** A sale of Mesita's stock uses the plain voucher keys and the place's bonus, draws on `special_advances`, and runs on Mesita's Stripe account.

**Open questions.** How big is the capacity, and who sets it? How big is the first purchase at a place? Can a Mexican guest pay Mesita's US company, or does the resale need a Mexican one?

**Suggestion:** the first purchase at a place is small, and the next ones grow as guests eat what Mesita bought.

## What already exists

- The table of purchases, `special_advances`, with what was paid, the credit bought and its payee.
- Growth capacity: its requests, its approval and its limit ([Balance limit](../credit-lines/README.md#two-capacities)).
- Admin's three doors and what the place sees.

## How to bring it

The pull request that ships the sale moves its facts to [Mesita Capital](../credit-lines/mesita-capital.md) and deletes this file.
