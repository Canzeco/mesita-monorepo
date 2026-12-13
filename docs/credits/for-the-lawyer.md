# For the lawyer

The questions Pato takes to a Mexican lawyer about Mesita's money (MESITA-3274), with a plain description of how the product works to read out first. Nothing here is legal advice. The Answers part stays empty until Pato pastes the lawyer's answers on MESITA-3274; an agent then writes each answer here and changes the topics it touches.

## How Mesita works (read this to the lawyer first)

- **Mesita processes prepayments.** A guest buys credit at one place in advance: a voucher (Small MX$200 +10% or Big MX$2,000 +20%, [Vouchers](../vouchers/README.md)) or an accepted bid ([Bids](../bids/README.md)). There is no cashback and no discount on the bill. A bill can also be paid by card through Mesita where the place switched Mesita Payments on: a direct charge on the place's own Stripe account, the place the merchant of record; Mesita's 5% of the card part is taken at the charge ([Pay bill](../pay-bill/README.md)).
- **The word "Discounts" on a button.** While a place has a voucher on sale, its card on Home shows a green button that says **Discounts**, on the guest web (mesita.ai) and on the phone; the place screen's button says Buy Credits. On the guest web it only leads to the app's download page; in the app it leads only to buying a voucher. The "discount" is the voucher's bonus credit, never money off the bill.
- **The place is the seller.** Every voucher is a direct charge on the place's own Stripe account. The guest's money lands with the place; Mesita never receives or holds it.
- **Credit is the place's debt.** The guest's credit can only be spent at that place, at the table, through the waiter. It is never cash, cannot be withdrawn and never expires. Mesita keeps the record (the ledger); the debt is the place's, and the owner signs the Credit Account saying so ([Credit lines › Sign the Credit Account](../credit-lines/sign-the-credit-account.md)).
- **Credit can be sent.** A guest can send part of their credit at a place to a friend as a one-time link. It stays spendable only at that place. In live mode sending stays off until this list is answered ([Gifts](../gifts/README.md)).
- **The fee.** Mesita takes 5% of a voucher's price and of the card part of a bill paid by card through Mesita, and 10% of the price of an accepted bid, never of the bonus or the tip. Stripe splits it off the guest's charge on the place's account as Mesita's application fee: the place receives the rest at once, and Mesita pays Stripe's card fee ([The order and the fee](the-order-and-the-fee.md)).
- **No refunds.** The checkout says "Credits are not refundable." Staff return money by hand only for Mesita's own error, fraud, a place that closed for good, or where the law requires it ([Disputes and refunds](../disputes-and-refunds/README.md)).
- **A place can close.** Staff close it, refund each guest's unspent paid money to their card (the bonus is cancelled) and ask the owner to pay Mesita the credit still owed ([Closure](../closure/README.md)).
- **Live, no real sale yet.** Stripe runs in live mode, but no real place is connected in live mode and no real voucher has been bought (MESITA-3279); the live Stripe key also needs replacing first (MESITA-6521).

## The questions

**A. Does Mesita need a license?**

1. With this setup (the money goes straight to the place, Stripe splits off Mesita's fee at each charge: 5% on vouchers and card bills, 10% on the bids it brought, and Mesita keeps the record), does Mesita need any license or registration in Mexico (Ley Fintech, CNBV, Banxico, CONDUSEF)?
2. Is credit that is spendable only at one place, never cash and never withdrawable, outside "fondos de pago electrónico"? (A secondary source, Rankia, says yes; please confirm.) Does it change anything that Mesita keeps the record while the place holds the money?
3. Guests can send credit to a friend, still spendable only at that place. Does that change the answer to 2?

**B. Credit and the guest**

4. Is a voucher with a bonus the place's gift card under consumer law (PROFECO)? What must the guest terms say, and who must say it: the place, Mesita, or both? A MX$10,000 voucher with a +50% bonus is out of the MVP and may come back as financing for a place ([Not built, and gone](not-built-and-gone.md)): what would it need that Small (MX$200) and Big (MX$2,000) do not?
5. Credit never expires today. May it expire, and may the bonus expire on different terms from the price paid? Is there a minimum period?
6. A place closes or leaves Mesita while guests still hold credit. Mesita refunds each guest's unspent paid money to their card from the place's Stripe balance and cancels the bonus, but does not back the debt itself. Is that lawful? What must a guest be told before buying?
7. A guest wants prepaid money back after the card refund window has closed. What route must exist, and who owes it?
8. A guest deletes their account while holding credit. May the bonus be cancelled while the money they paid is refunded, or may the whole balance be cancelled?
9. Anti-money-laundering: does selling prepaid vouchers count as a "vulnerable activity" (prepaid cards, vales, monederos)? Above what amount? Big is MX$2,000 a voucher, and a guest can hold several; the MX$10,000 voucher, if it returns, would raise that.
10. **"Credits are not refundable."** Does this line (printed under Buy Credits and on the voucher ticket) hold under PROFECO? If not, what may the checkout say? The same question for the "no refunds" line on what a place pays Mesita ([Referrals › Open questions](../referrals/open-questions.md)): a bank can reverse a card payment whatever the checkout says.

**C. Tax and invoices**

11. A bill is paid partly or wholly with credit. Who issues the factura (CFDI), for what amount, and when: when the voucher is sold or when the credit is spent? How is the bonus treated? The checkout says "Need an invoice? Ask the restaurant directly."

**D. Data**

12. A voucher is charged on the place's own Stripe account, so the place's Stripe dashboard shows the charge and the card details Stripe keeps with it. Mesita's Business screens show the place each paying guest's first name, photo and a per-place code ([Business app › Monitor](../business-app/monitor.md)), never a member id. What must the privacy notice say about sharing guest data with the place?

**E. The place's agreement**

13. **Closure.** The Credit Account has no closure clause. It says the guests' credit is the place's debt and that credit already sold stays owed and honoured, but not that the place pays Mesita when it closes. What must it say? Can Mesita collect the closure total (the credit guests still hold, at face value) from the owner, and what if the owner does not pay?
14. **The pilot.** Can a pilot with two or three places run before all of the above is settled, on the Credit Account as signed in the app (there is no DocuSign)? What must the agreement with the place say?

## Answers

None yet. When Pato pastes the lawyer's answers on MESITA-3274, an agent writes each one here under its number, with the date, and changes the topics it touches (the checkout copy, the Credit Account text, sending in live mode, Closure).
