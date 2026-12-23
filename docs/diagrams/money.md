# Money

Who holds which Stripe account, and every way money moves. It is a map, not a lifecycle: each row's own states are in the other diagrams. Rows 1 to 7 and 13 to 15 are the code as it is. Rows 8 to 12 are a proposal of 2026-12-22; of them, only what row 15 says is built.

## Who holds what in Stripe

| Who | What they hold |
| --- | --- |
| Mesita, a US company | The Stripe platform account. It sells only Mesita's own things, and guests' saved cards live on it |
| Each place, in Mexico, the US or Canada | Its own Stripe account, connected to Mesita's. It is the seller on every bill, voucher and bid, and Stripe pays it out to its own bank |
| Guest | No Stripe account. Pays by card, Apple Pay or Google Pay. Holds credit for one place in Mesita's ledger; credit never moves to another place |
| Referrer | No Stripe account. Is paid in their bank account |

Mesita holds no balance for payouts today: Stripe Global Payouts needs two financial accounts on Mesita's own account, and neither is set up.

## What moves today

**Diagram:** [money.mmd](money.mmd). A solid arrow is live; a dotted one is built and switched off.

| # | What | Who pays whom | How it moves | The seller | State |
| --- | --- | --- | --- | --- | --- |
| 1 | Pay Bill, the card part | Guest → place | Card charge on the place's Stripe account | The place | Live, where the place turned card bills on |
| 2 | Buy Credits | Guest → place | The same | The place | Live |
| 3 | Bid Credits | Guest → place | The same, when the place accepts | The place | Live |
| 4 | Gift Credits | Guest → guest | No money. Credit moves in the ledger, at the same place | Nobody | Live |
| 5 | Payout | Place → its bank | Stripe's own payout; Mesita has no code in it | — | Live |
| 6 | Add a place (US$20) · Premier (US$200 a year) | Owner or guest → Mesita | Card charge on Mesita's own Stripe account | Mesita | Live |
| 7 | Referral commission | Mesita → referrer's bank | Stripe Global Payouts, when staff press Pay | — | Built and off |
| 13 | Refund of locked credit | Mesita → guest's bank | Stripe Global Payouts, when staff press Pay | — | Built and off |
| 14 | The debt of an ended Commerce account | Place → Mesita | Card charge on Mesita's own Stripe account | — | Built and off |
| 15 | A Special voucher | Guest → place, and Mesita's share place → Mesita | Card charge on the place's Stripe account; Mesita's share (90% of the price) is the application fee on it | The place | Built and off |

- **Mesita's fee on rows 1 to 3** is 5% (of a bill's card part, of a voucher's or a bid's price), carried by the charge as Stripe's application fee. It is built and off (`money_config.collect_fee`): Stripe refused it from a US platform on a Mexican account. Today the place keeps the whole price, less Stripe's card fee, which the place pays.
- **Rows 7 and 13** wait for the flag `global_payouts`, which waits for Stripe to approve Mesita; no payout has ever been sent. Row 7 also waits for Referrals itself (`genesis_partners`, off). Row 14 waits for `commerce_terminate`.
- **Row 15** is the sale side of rows 8 and 11, built in MESITA-7718: credit a place sells out of a Mesita Capital purchase ([Special vouchers](../vouchers/special.md)). It waits for the flag `special_vouchers` and for `money_config.collect_special_share`, and that switch waits for the same answer from Stripe as the 5%. The advance itself (row 8) is still paid outside Mesita, by bank: staff only record it, and no code sends it. A refund comes off the place's Stripe balance, and Mesita then owes the place back its share of that sale; a person settles it.
- **Row 6** has no Pro and no Max: Premier is the one paid plan. On the phone the same two prices are built for Apple's and Google's sheet, off (`store_purchases`).

## What is proposed

**Diagram:** [money-proposed.mmd](money-proposed.mmd). Nothing here is live. Row 11's sale is built and off, as row 15 above; the rest is not built.

| # | What | Who pays whom | How it would move | The seller | State |
| --- | --- | --- | --- | --- | --- |
| 8 | Mesita buys meals in advance from a place | Mesita → place's bank | A bank transfer made by hand, in pesos, which staff then record. The place invoices Mesita outside Stripe. Mesita receives credit at that place, at +100% | The place, to Mesita | Proposed |
| 9 | Test exit: give the credit away | Mesita → guest | No money. A gift in the ledger; it proves the loop | Nobody | Proposed |
| 10 | Route A: Mesita resells | Guest → Mesita | Card charge on Mesita's own Stripe account | Mesita | Open |
| 11 | Route B: the place sells | Guest → place | Card charge on the place's account; Mesita's share is the fee on it, up to all of it | The place | Built and off as row 15 |
| 12 | A card for the owner | Mesita → issuer → the place's card | Bank transfer to the issuer, then its API; never fed by Stripe payouts | — | Waits for a licensed issuer |

- Row 8 is a purchase of meals in advance, never a loan. It needs no card and no new company. It goes to the place's bank, never into its Stripe account, and the place reads it in Activity › Funding. Sending it from code would need Global Payouts, which Stripe has not approved for Mesita.
- A Mexican company with its own Stripe Mexico account does not exist. It would be needed only to resell at scale in Mexico.
- Rows 10 and 11 are two different charges, not a setting: who is liable is fixed per place, not per sale.

## When something goes wrong

- **Rows 1 to 3 and 15.** A refund or a dispute comes off the place's Stripe balance. A negative balance the place cannot repay is Stripe's (`losses.payments = stripe`), not Mesita's. Mesita makes no refunds.
- **Rows 6 and 10.** Mesita's own sales: Mesita covers every refund and dispute.
- **Rows 7, 8 and 13.** A payout to a bank cannot be pulled back, so approval before sending has to be strict. Today a person presses Pay for each one.

## Open questions

For Stripe:

1. What review lets a US platform take its fee on a Mexican place's account? It unlocks the 5% and route B.
2. Is reselling a place's prepaid credit approved? It unlocks route A.
3. Is paying a supplier by global payout an approved use, and can the place's existing connected account receive it?

For a Mexican tax advisor:

1. When is IVA due: when the credit is sold or when the meal is eaten?
2. Who invoices whom on rows 8, 10 and 11, and is tax paid twice on route B?
3. Is row 8 a purchase for tax purposes, as designed, and does it create a taxable presence for the US company?

Docs: [Special vouchers](../vouchers/special.md) · [Stripe Connect](../stripe-connect/README.md) · [Charging a guest](../stripe-connect/charging.md) · [Mesita's fee](../pricing/mesitas-fee.md) · [Pricing](../pricing/README.md) · [Gifts](../gifts/README.md) · [Paying people in their bank](../disputes-and-refunds/paying-people.md) · [Referrals](../referrals/README.md) · [Pay the debt](../credit-lines/pay-the-debt.md) · [Negative balances](../closure/negative-balances.md) · [The board](../design/canvases.md)
