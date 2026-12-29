# Terminate a Merchant account

Terminating ends a place's [Merchant account](commerce-accounts.md) for good. It cannot be undone. The place stops selling and taking payments through Mesita at once, the credit its guests hold there locks, and the place owes the whole of it. Mesita pays each guest when the place pays Mesita, never before, and promises no date.

**Built, and off.** All of it sits behind the flag `commerce_terminate`, which stays off until the lawyer's contract text is published ([For the lawyer: termination](../credits/for-the-lawyer-termination.md)). While it is off the Terminate page (Business › Settings › Place) explains how ending works and says it is not open yet, with no button (MESITA-7230); Admin shows nothing; both doors answer 404 `not_available`, and the database function refuses too. What an ended account shows (the locked card, the ended page) does not read the flag: it exists only where an account ended.

**It ends the account, not the place.** The place stays on Mesita with its profile, Premier, reservations and team. It is also the step before Remove: an owner removes a place only once its account is settled ([Removing a place](../managers/joining-and-handing-over.md#removing-a-place)). While the flag is off, an owner who wants out sees the place as Closing and is sent to support@mesita.ai. Staff see the places guests report on [Signals](../closure/signals.md), which never terminates.

The states are drawn in [Merchant account](../diagrams/commerce-account.md).

## Who can end it

| Who | Where | Door |
| --- | --- | --- |
| The place's owner, never an editor | Business › Settings › Place › **Terminate account**: a page on the web, a sheet on the phone ([Payments](../business-app/payments.md#terminate)) | `business-commerce-terminate` |
| Mesita staff (super admins), with a note of up to 500 characters | Admin › Revisions › Approvals › All places, **Terminate** in the Closure column | `admin-commerce-terminate` |

A super admin who is not the place's owner is refused at the owner's door (403 `owner_only`) and uses Admin. Staff's note is kept on the account and is never shown to the owner.

Both doors take the same body. `{ place_id, action: "preview" }` reads what ending it now would do: what the place would owe, how many guests hold credit, how many open gift links and live bids it would close, and any money in flight that makes it wait. `{ place_id, action: "terminate", commerce_account_id, expected_cents }` (plus `note` from staff) ends it. `expected_cents` is the amount the person read on screen; if the amount moved since, nothing ends and the answer is 409 `amount_changed` with the new amount.

The owner confirms in three steps in one dialog: what it does, how much the restaurant will owe, and a typed word (END, TERMINAR, ENCERRAR). Only the last step says it cannot be undone. Staff confirm once, with the amount and the note.

## What the end does

`commerce_account_terminate` runs in one transaction, under the place's money lock, so no sale lands halfway:

1. **Bids.** The place leaves every live bid. A bid sent only to this place ends unaccepted, and its guest is told as for any expired bid. No card was charged.
2. **Gift links.** Every open link of the account goes back to the guest who sent it. A link whose sender's account is gone stays unclaimable, and its amount stays in the debt.
3. **Refunds.** One `commerce_refunds` row per guest: the credit they hold in this account at face value, bonus still pending included. Credit no guest can be named for is one row with no guest; a [Quick Checkout](../vouchers/quick-checkout.md) voucher nobody took is in it.
4. **The debt.** `owed_cents` is the sum of those rows, in the place's currency. The account becomes `payment_due`, or `settled` when nothing is owed. Who ended it, when, as owner or staff, and the note are written once.
5. **Everything stops.** The signature ends, a balance limit request still waiting is withdrawn, and Mesita's two switches (Vouchers and Pay Bill) go off and stay locked until staff open the next account.

A second call answers the stored end with `already: true` and writes nothing. A deferred database check refuses any commit where an ended account's refunds do not sum to its debt.

Refusals: `owner_only`, `note_required`, `no_account`, `not_signed` (nothing was ever signed and nothing is owed, so there is nothing to end), `other_currency`, `amount_changed`, and money in flight: `purchase_in_flight` (a guest is paying for a voucher, or a payment nobody could read yet), `bill_in_flight` (a guest is paying a bill) and `bid_in_flight` (a bid's card is being charged). Nothing is cancelled for the guest: the person waits a few minutes and tries again. Before it counts, the door settles the purchases Stripe has already answered, so a paid voucher is in the amount.

## After the end

- **Nothing sells or spends.** Vouchers, bids and Pay Bill (cash included) answer what they answer for a place Mesita switched off. Signing the Merchant account, connecting or confirming Stripe, asking for a balance limit, adding the place's card to a wallet, sending a bill, accepting one and sending a gift answer 409 `commerce_account_terminated` with a plain sentence.
- **The guest's credit is locked.** It is in no balance and spends nowhere. `consumer-wallet-get` answers it apart, as `locked: { amount_cents, since, refund_ids }` on the place's balance, from the refunds not yet sent. The phone shows the place's card with the amount, a lock, and "The restaurant's account ended, so this credit is locked. Mesita pays you when the restaurant pays Mesita." **See your Refund** opens [the Refund ticket](../tickets/refund.md).
- **The place sees what it owes.** Business › Payments becomes one card: "This Merchant account ended", the date, the amount owed, and how to [pay it](pay-the-debt.md).
- **The owner sees each guest's refund** (MESITA-8053), in a second card under it, "Refunds to your guests": one line a guest with a first name and one initial, the amount, and one of five states. There is no button: the place pays Mesita once and Mesita pays each guest. Editors and staff looking at the place do not get the list.

  | The place reads | When |
  | --- | --- |
  | Waiting for your payment | The place has not paid Mesita |
  | Not recovered | Staff said the money could not be recovered |
  | With Mesita | The place paid; Mesita has not sent it yet |
  | On its way to their bank | Sent |
  | In their bank | Paid |

  The place reads less than the guest and staff do ([Refund](../tickets/refund.md#its-state)). That a guest has no bank account on file, or that a payout failed, is between the guest and Mesita: both read **With Mesita**. A refund no guest can be named for reads "A guest". The list holds the first 100 (`placeRefundRows`, `_shared/refunds/place-refunds.ts`); `commerce_refund_facts` takes the account as a sixth argument for it. If its read fails, the card above is drawn without it.
- **Staff see it** on All places: the account's number and state, when it ended, what it owes and its payment, with **Record a transfer** and **Collection** ([In collection](collection.md)).
- **People are told once.** Each guest with a refund gets a Me › Notifications row `credit_locked`; the place's owner and editors, except whoever ended it, get `commerce_ended`; the [guarantor](the-guarantor.md), when something is owed, gets `guarantor_debt` with the amount and the page where they can pay ([What Mesita sends](../notifications/what-mesita-sends.md)).

## Money that moves afterwards

A card refund from the place's Stripe dashboard, a lost dispute or a charge that lands late still writes to the ended account's ledger. Each such line runs `commerce_account_debt_sync(account)`, the one rule:

- **While the debt is unpaid** (`payment_due`, `in_collection`), the refunds and the debt follow what the guests hold: a refund to a guest's card lowers that guest's row and the debt, a late charge raises both, and a debt that reaches zero settles the account.
- **Once the place has paid** (`clearing`, `settled`), nothing changes, and staff get the finding `commerce_late_money` on Admin › Issues ([Money issues](../disputes-and-refunds/money-issues.md)).

The refunds always sum to the debt. If the payment is later refunded or disputed the account is unpaid again and the first rule applies, except to a refund on its way or paid, which keeps its amount. One whose payout failed or came back was not sent.

**A voucher nobody took** can still be taken after the end. Its share moves out of the row with no guest to the person who takes it, as a Refund, with the debt unchanged. Two cases go to staff instead, with the finding `voucher_unclaimed_after_close`: that person's refund already left, or the voucher was paid after the place paid Mesita.

## The next account, and deleting

Only staff open another account, and only once this one is Settled ([Merchant accounts](commerce-accounts.md#opening-another-account)); opening it turns Mesita's two switches back on. A place that ever signed a Merchant account is never deleted, paid or not: it is closed and hidden ([Closing a place](../closure/closure.md#deleting-a-closed-place)).

A guest who deletes their account while Mesita still has to pay them is warned first ([Closing an account](../consumers/closing-an-account.md)).

Pinned by `tests/database/commerce_terminate.test.sql`, `_shared/business/commerce-terminate.test.ts` and `_shared/refunds/place-refunds.test.ts`.
