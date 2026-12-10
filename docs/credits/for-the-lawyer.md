# 14. For the lawyer

The questions Pato takes to a Mexican lawyer for MESITA-3274 (E11). They replace the 2026-11-09 list on that issue, rewritten to how Mesita works on main (MESITA-6560, after the 2026-12-08 restructure). Nothing here is legal advice; the Answers part stays empty until Pato pastes the lawyer's answers on MESITA-3274, and an agent then writes them here and into the topics they change.

Dropped from the 2026-11-09 list because the model they asked about is gone: the monthly fee invoice (old Q11: there is no fee invoice, §7), a US company billing Mexican businesses (old Q12: Mesita bills no place, §7), the Story voucher (old Q14: the Story reward is gone, see Not built, and gone) and every cashback question (there is no cashback).

## How Mesita works today (read this to the lawyer first)

- **Mesita only processes prepayments.** A guest buys credit at one place, in advance: a voucher (Small MX$100 +10%, Medium MX$1,000 +15%, Big MX$10,000 +50%, §5) or an accepted bid (§13). There is no cashback, no discount and no card bill payment inside Mesita.
- **The word "Discounts" on a button.** On the guest web (mesita.ai), while a place has a voucher on sale, its card shows a green button that says **Discounts +N%** (MESITA-6563); the phone's button says Buy Credits. On the guest web it only opens the app's download page; in the app, buying a voucher is the only thing it leads to. The "discount" is the voucher's bonus credit, never money off the bill.
- **The place is the seller.** Every voucher is a direct charge on the place's own Stripe account in Mexico. The guest's money lands with the place; Mesita never receives or holds it.
- **Credit is the place's debt.** The guest's credit can only be spent at that place, at the table, through the waiter (§10). It is never cash, cannot be withdrawn and never expires. Mesita keeps the record (the ledger); the debt is the place's, and the place's owner signs the Credit Account saying so (§2).
- **Credit can be sent.** A guest can send part of their credit at a place to a friend as a one-time link (§11). It stays spendable only at that place. In live mode sending waits on this list.
- **The fee.** Mesita's fee is 5% of the price, never the bonus (§7). Today no charge carries it, so Mesita earns nothing on a voucher. It starts only once Pato picks one of the two routes in MESITA-6459: Stripe sales enabling US→MX destination charges with a platform fee, or Mesita as merchant of record (which needs this lawyer). The rule is decided: a place nets 95%, and Stripe's fee comes out of Mesita's 5% (§7).
- **No refunds.** The checkout says "Credits are not refundable." Staff return money by hand only for Mesita's own error, fraud, a place that closed for good, or where the law requires it (§8).
- **A place can close.** Staff close it, refund each guest's unspent paid money to their card (the bonus is cancelled) and ask the owner to pay Mesita the credit still owed (§9).
- **Live, no real sale yet.** Stripe has run in live mode since 2026-12-06. No real place is connected in live mode and no real voucher has been bought yet (MESITA-3279); the live Stripe key also needs replacing first (MESITA-6521).

## The questions

**A. Does Mesita need a license?**

1. With this setup (the money goes straight to the place, Mesita keeps the record and, later, takes a 5% fee from each sale), does Mesita need any license or registration in Mexico (Ley Fintech, CNBV, Banxico, CONDUSEF)?
2. Is credit that is spendable only at one place, never cash and never withdrawable, outside "fondos de pago electrónico"? (A secondary source, Rankia, says yes; please confirm.) Does it change anything that Mesita keeps the record while the place holds the money?
3. Guests can send credit to a friend, still spendable only at that place (§11). Does that change the answer to 2?

**B. Credit and the guest**

4. Is a voucher with a bonus the place's gift card under consumer law (PROFECO)? What must the guest terms say, and who must say it: the place, Mesita, or both? Does Big (MX$10,000 +50%) need anything Small and Medium do not?
5. Credit never expires today. May it expire, and may the bonus expire on different terms from the price paid? Is there a minimum period?
6. A place closes or leaves Mesita while guests still hold credit. Mesita refunds each guest's unspent paid money to their card from the place's Stripe balance and cancels the bonus, but does not back the debt itself. Is that lawful? What must a guest be told before buying?
7. A guest wants prepaid money back after the card refund window has closed. What route must exist, and who owes it?
8. A guest deletes their account while holding credit. May the bonus be cancelled while the money they paid is refunded, or may the whole balance be cancelled?
9. Anti-money-laundering: does selling prepaid vouchers count as a "vulnerable activity" (prepaid cards, vales, monederos)? Above what amount? Big is MX$10,000 a voucher, and a guest can hold several.
10. **"Credits are not refundable."** Does this line (the checkout copy under Buy Credits and on the voucher ticket, §5) hold under PROFECO? If not, what may the checkout say? The same question for the "no refunds" line on what a place pays Mesita (Referrals, Open questions): a bank can reverse a card payment whatever the checkout says.

**C. Tax and invoices**

11. A bill is paid partly or wholly with credit. Who issues the factura (CFDI), for what amount, and when: when the voucher is sold or when the credit is spent? How is the bonus treated? The checkout today says "Need an invoice? Ask the restaurant directly."

**D. Data**

12. A voucher is charged on the place's own Stripe account, so the place's Stripe dashboard shows the charge and the card details Stripe keeps with it. Mesita's own Business screens show the place each paying guest's first name, photo and a per-place code (Docs › Apps › Business Monitor), never a member id. What must the privacy notice say about sharing guest data with the place?

**E. The place's agreement**

13. **Closure.** The Credit Account has no closure clause (§9: "Nothing names closing"). It says the guests' credit is the place's debt and that credit already sold stays owed and honoured, but not that the place pays Mesita when it closes. What must it say? Can Mesita collect the closure total (the credit guests still hold, at face value) from the owner, and what if the owner does not pay?
14. **The pilot.** Can a pilot with two or three places run before all of the above is settled, on the Credit Account as signed today in the app (DocuSign is not built, §2)? What must the agreement with the place say?

## Answers

None yet. When Pato pastes the lawyer's answers on MESITA-3274, an agent writes each one here under its number, with the date, and changes the topics it touches (the checkout copy, the Credit Account text, sending in live mode, Closure).
