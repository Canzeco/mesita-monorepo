# 2. Voucher (buying credits)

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
| Processing | Amber | The card is still going through |
| Paid, bonus pending | Blue | What you paid is spendable; the bonus is on its 3-hour hold |
| Completed | Green | All of it is spendable |
| Refunded | Grey | Money went back to the card, credit removed |

The voucher ticket's two moves are each told once (MESITA-5757): when it becomes Paid, bonus pending (or Completed, with no bonus) the guest gets one Me › Notifications row, "MX$1,000 in credits at the place. Bonus of MX$150 in 3 hours.", and a push behind `voucher_principal_credited`; when the bonus lands and it becomes Completed, one more row, "MX$150 is ready to spend", and a push behind `bonus_credited`. A basket is one row for its charge. Failed and Refunded tell nothing. Full rules: Docs › Credits, "The guest is told twice per purchase".
