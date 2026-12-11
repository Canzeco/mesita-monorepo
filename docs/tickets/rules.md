# Rules

- Every row wears exactly one status box, at the right, under its amount when it has one; the ticket's own page shows the same box, word and colour under its headline. A voucher's page says exactly its row's word: Processing · Paid, bonus pending · Completed · Failed · Disputed · Refunded, never a date in the status. The phone folds a bonus into its voucher's row and reads a refunded voucher as Refunded; its Tickets tabs are Visits · Vouchers · Bids · Gifts, Bids only while the `bids` flag is on.
- A voucher ticket is the receipt of one purchase; credit is one pool per place. So a voucher has no Used or Partly used status.
- The guest's voucher ticket ends with the two legal lines Buy Credits prints, the no-refund statement and the invoice line, in the guest's language. They come from `consumer-wallet-get`'s top-level `checkout_copy`, the stored configuration (Docs › Credits, Checkout copy), with the default wording when the read lacks a line. The phone prints them: `credit.ts` and `credit-screen.tsx`. A refunded purchase's ticket prints neither line.
- The word is the step the ticket stands on; the colour is one of the five above and means the same on every ticket type.
- A new status needs a row in the catalog (the code and the table here) and one of the five colours; a sixth colour is a decision for Pato.
