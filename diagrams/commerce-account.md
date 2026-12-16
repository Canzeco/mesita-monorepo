# Commerce account

A place is the big box: its profile, its reviews, its reservations. Its **Commerce account** is a smaller box inside it, the part that sells: the Stripe connection, the signed Credit Account, the credit lines, and the credit guests hold, which the place owes them. A place may have several over the years and only one open at a time. Nothing moves from one to the next.

**Diagram:** [commerce-account.mmd](commerce-account.mmd). From connecting Stripe to selling, what pauses it, and how it ends and another one opens.

| State | What it means | Stored in `commerce_accounts.status` |
| --- | --- | --- |
| Setting up | Stripe, the signature or the first credit line is missing | `open` |
| Active | It sells | `open` |
| Paused | It sold before and cannot now: a Stripe problem, a new owner, or Mesita stopped its sales | `open` |
| Payment due | Terminated; the restaurant owes what its guests held | `payment_due` |
| In collection | Terminated; it did not pay and staff took the case further | `in_collection` |
| Clearing | Terminated; it paid and Stripe has not released the money | `clearing` |
| Settled | Terminated; it owes nothing | `settled` |

- **Built today:** the account's own record, one open at a time, every contract, line and credit tied to its account, and staff opening the next one.
- **Designed, not built yet (MESITA-7122):** Terminate and everything after it. No button or function ends an account, so every account is `open`.
- Setting up, Active and Paused are read from Stripe, the signature and the credit lines, and never stored.
- A terminated account never opens again. The database refuses it.
- Another account opens only when the last one is Settled, Google says the place is operating, the place is not closed, and a person at Mesita opens it with a note.
- A new owner is not a new account: they confirm Stripe and sign the same one ([Place](place.md)).

Docs: [Commerce accounts](../docs/credit-lines/commerce-accounts.md) · [Credit lines](../docs/credit-lines/README.md) · [Stripe Connect](../docs/stripe-connect/README.md)
