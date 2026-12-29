# Refund

When a place's Merchant account ends, the credit its guests hold there locks. The place owes it to Mesita, and Mesita pays it on to each guest: one **Refund** per guest per ended account. It is not a refund of the sale.

**Diagram:** [refund.mmd](refund.mmd). From the locked card to the money in the guest's bank account. The ticket is built. Staff pay in Admin › Revisions › Refunds. Nothing is paid while the flag `global_payouts` is off.

| The guest reads | What it means |
| --- | --- |
| Pending | The place has not paid Mesita. In collection reads the same |
| Not recovered | The place never paid and staff could not recover the money. Mesita does not pay it, and says so |
| Processing | The place paid: Stripe has not released the money, or Mesita pays next |
| Bank account needed | The guest adds a bank account, or fixes the one the money came back from |
| Sent | On its way to the bank |
| Completed | Stripe posted it to the bank |
| In review | Mesita fixes a problem; the guest does nothing |

- **Stored:** the amount and the last payout, in `commerce_refunds`. The state is worked out on each read, never stored.
- **Money is sent only while the account is Settled.** A refund or a dispute of the place's payment sends every unsent Refund back to Pending. One on its way or paid keeps its amount and its state, whatever the place does later.
- Not recovered is not the end: the place still owes the debt, and if it pays the Refund moves on.
- A payout that failed, or that the bank sent back, carried nothing: the Refund can be paid again.
- A Refund that reaches zero is gone: the guest's own bank already gave the money back.
- While bank payouts are closed nobody is asked for a bank account: the ticket reads Processing and says Mesita keeps the money.
- Credit bought with no account ([Quick Checkout](../vouchers/quick-checkout.md), built and off) that nobody took is a Refund with no owner. Whoever opens its link first takes their share of it, before or after the place pays, and it follows the same states.
- The locked credit is never spendable, in any state, nor under the place's next account.

Docs: [The Refund ticket](../tickets/refund.md) · [Merchant account](commerce-account.md) · [Payouts in Admin](../admins/payouts.md) · [Paying people in their bank](../disputes-and-refunds/paying-people.md)
