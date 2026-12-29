# When Stripe reports a refund

Mesita makes no refunds, and has no button or Edge Function that could. A place can still refund a guest's charge in its own Stripe dashboard, because the charge lives on its account. When it does, Mesita hears it from Stripe and takes the credit back, so nobody keeps credit that nobody paid for. The same ledger rule runs for a lost dispute ([Disputes](disputes.md)).

## How Mesita hears of it

Stripe sends `charge.refunded` to the Connect webhook, `webhook-stripe-event` (`_shared/wallet/connect-events.ts`, the event's work in `connect-event-dispatch.ts`). It runs `wallet_refund_purchase` for a voucher or a won bid, and `wallet_refund_payment` for a card charge on a bill, of which there are none since MESITA-8096. Both are safe to replay. A refund after a lost dispute adds back what the dispute took, because Stripe's `amount_refunded` does not count it.

## What the ledger does

`wallet_refund_purchase`:

- It takes back the purchase's bonus and whatever paid credit is still available, less what accepted bills hold.
- Whatever it cannot take back is booked **uncovered**, and the purchase goes to `needs_review`, so it lists on [Money issues](money-issues.md).
- Credit the guest moved into an open gift link is not available, so it is booked uncovered too. When the guest takes that link back, `wallet_take_back_gift` reverses the uncovered amount out of the returning credit (reason `gift_back`), oldest purchase first, and a purchase with nothing left uncovered moves to `refunded` or `partly_refunded` ([Sending credit › Take back](../gifts/sending-credit.md#take-back)).
- An open bill is left alone: a waiter may be at the table.
- It reads the wallet at `clock_timestamp()` once `wallet_lock` is held, as `wallet_send_credit` does, so a gift that won the lock first counts as spent and the ledger never goes below zero.

**A voucher nobody took yet** ([Quick Checkout](../vouchers/quick-checkout.md)) has no guest to take credit back from. The refund cancels the credit itself, bonus included, whether or not the bonus landed; a partial one leaves the same share of the price and of the bonus. Nothing is uncovered. Once someone takes it, the rules above are theirs.

## What people see

The guest's voucher or bid ticket reads **Refunded**, with what went back to the card; a part says the part ("Refunded MX$200 of MX$1,000"). The place's Activity page shows the same word. The owner's Vouchers page draws one line where a refund would be, saying voucher purchases are not refunded (`refund_note`, from `money_config.checkout_copy.staff_refund`).

## Who pays

The money comes off the place's Stripe balance, since the charge was made on its account; the Merchant account says refunds and card disputes are carried by the place. Stripe's own fee is not returned, and neither is Mesita's: Stripe returns an application fee only when the platform asks, and Mesita does not ([Mesita's fee](../pricing/mesitas-fee.md)).
