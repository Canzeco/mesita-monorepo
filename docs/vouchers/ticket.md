# The voucher ticket

Every voucher purchase is a ticket that stands on exactly one status, shown as one coloured box at the right of its row on the guest's Tickets, the place's Monitor and Admin. The statuses come from the ticket catalog (`packages/place-profile/src/lib/ticket-catalog.ts`, copied to `_shared/tickets/catalog.ts`); how every ticket type works is [Tickets](../tickets/README.md).

```mermaid
flowchart LR
  PICK["Pick an offer"] --> CARD["Card payment"]
  CARD -->|"going through"| PROCESSING["PROCESSING"]
  PROCESSING -->|"paid, with a bonus"| BONUS["PAID, BONUS PENDING: paid part spendable, bonus lands 3 h later"]
  PROCESSING -->|"paid, no bonus"| COMPLETED["COMPLETED"]
  BONUS -->|"the bonus lands"| COMPLETED
  PROCESSING -->|"the payment did not go through"| FAILED["FAILED"]
  BONUS -.->|"the bank opens a chargeback"| DISPUTED["DISPUTED"]
  COMPLETED -.->|"the bank opens a chargeback"| DISPUTED
  DISPUTED -.->|"won"| COMPLETED
  DISPUTED -.->|"lost, once the credit is taken back"| REFUNDED["REFUNDED"]
  COMPLETED -.->|"refund"| REFUNDED
  BONUS -.->|"refund"| REFUNDED
```

| Status | Colour | When |
| --- | --- | --- |
| Processing | Amber | The card is still going through, or the purchase is under review, was never paid, and Stripe has not said how its charge ended |
| Paid, bonus pending | Blue | What the guest paid is spendable; the bonus is on its 3-hour wait |
| Completed | Green | All of it is spendable |
| Failed | Red | The payment did not go through or the pay window ran out; nothing was issued |
| Disputed | Red | The cardholder's bank opened a chargeback; a lost one stays here until the credit is taken back |
| Refunded | Grey | Money went back to the card and the credit was removed; a partial refund reads "Refunded MX$200 of MX$1,000" |

Completed is not final: a refund or the bank can still reach it.

**How a stored row reads** (`voucherTicketStatus`): `opening` and `open` are Processing; `failed` and `expired` are Failed; `paid` is Paid, bonus pending while its bonus entry is still in the future, else Completed; a `paid` purchase with an open or lost dispute is Disputed; `refunded` is Refunded; `partly_refunded` is Refunded, or Disputed while a dispute is open; `needs_review` is Processing if it was never paid, else Refunded or Disputed. A purchase never reads more bought than its money says.

**Where the guest sees it.** Tickets › Vouchers lists every purchase. A credited one is a line of the guest's ledger (its bonus folded in). One with no credit yet has no ledger line, so the Wallet read (`consumer-wallet-get`) lists it apart as `purchases` (`uncreditedPurchases` in `_shared/wallet/wallet-read.ts`): every one still Processing, and every Failed one for 7 days, newest first, at the top of the tab. A bid's purchase is its bid's ticket, never here. A voucher bought with [Quick Checkout](quick-checkout.md) is nobody's ticket until it is taken; then it is that person's, dated by the payment. A tap opens its ticket, found by the purchase's id, as for a credited one. So a guest whose charge is still being confirmed sees a Processing ticket after closing the app, and a Failed one if it fails.

**What the guest is told.** When the ticket becomes Paid, bonus pending (or Completed, with no bonus) the guest gets one Me › Notifications row and a push, "MX$2,000 in credits at (place). Bonus of MX$200 in 3 hours." (switch `voucher_principal_credited`); when the bonus lands and it becomes Completed, one more, "MX$200 is ready to spend" (switch `bonus_credited`). A basket is one ticket for its charge. Failed and Refunded tell nothing.

**The card that paid.** The ticket's list of events says "Paid with Visa •• 4242", or Apple Pay or Google Pay. The brand and last four digits come from Stripe's charge, not from the guest's saved cards today, and are stored once on the purchase (`card_brand`, `card_last4`) by the writer of Stripe's fee, `recordStripeFee`, when the Connect receiver hears the payment. The Wallet read sends them on each line as `paid_with`. A purchase with nothing recorded shows no such event.

**What the ticket prints.** A paid voucher names who was paid and Stripe's reference of the payment ([Tickets › rules](../tickets/rules.md)). The voucher ticket carries the checkout lines: the no-refund line and the invoice line as stored in `app_texts`, else their defaults in the reader's language ([Catalog and prices](catalog-and-prices.md)). The place's Monitor ticket also draws how the sale divides between the place and Mesita ([Business app › Monitor](../business-app/monitor.md)).
