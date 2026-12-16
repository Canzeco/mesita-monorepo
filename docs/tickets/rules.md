# Rules

The few rules every ticket screen follows, whatever the ticket type or app.

- **One box.** Every row wears exactly one status box, at the right, under its amount when it has one. The ticket's own page shows the same box, word and colour under its headline.
- **The word is the step; the colour is one of five.** The word is the step the ticket stands on. The colour is one of [the five](the-five-colours.md) and means the same on every ticket type.
- **The words stay English.** Status labels are the same English word in every language. They are glossary words (`assets/i18n/glossary.json`), and `deno task test:rules` fails a translated one. Other features that need similar words pick their own (Me › Referrals says "Moved to Stripe", not "Sent").
- **No status outside the catalog.** A new status needs a row in the catalog file and in [the table](the-catalog.md), and one of the five colours. A sixth colour is a decision for Pato.
- **A voucher's page says exactly its row's word:** Processing · Paid, bonus pending · Completed · Failed · Disputed · Refunded, never a date in the status.
- **A voucher is a receipt, not a balance.** A voucher ticket is the receipt of one purchase, while credit is one pool per place. So a voucher has no Used or Partly used status.
- **The phone folds a bonus into its voucher.** The bonus is not a ticket of its own; it is a part of its voucher's row and page. The phone reads a refunded voucher as Refunded.
- **The legal lines.** The guest's voucher ticket ends with the two legal lines Buy Credits prints, the no-refund statement and the invoice line, in the guest's language. They come from `consumer-wallet-get`'s top-level `checkout_copy`, the stored configuration edited in Admin › Configurations › Checkout copy ([Configurations](../admins/configurations.md)), with the default wording when the read lacks a line. The phone prints them in `features/settings/credit.ts` and `screens/credit-screen.tsx`. A refunded purchase's ticket prints neither line.
- **A Refund is not a Refunded voucher.** Refunded means the sale's money went back to the card. A [Refund](refund.md) is what Mesita pays a guest after a place's account ended.
- **Payments and payouts are not tickets** and keep their own words.
