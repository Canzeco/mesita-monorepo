# For the lawyer

The brief Pato forwards to a Mexican lawyer about Mesita's money (MESITA-3274): a cover note, how Mesita works, the questions, and what we need back. Nothing here is legal advice. The Answers part stays empty until Pato pastes the lawyer's answers on MESITA-3274; an agent then writes each under its number and changes the topics it touches.

## Cover note

**Español.** Hola. Le escribo por Mesita (mesita.ai), una app donde los comensales compran crédito prepagado en un restaurante y lo gastan ahí mismo. La opera Canzeco, una empresa de Delaware; los restaurantes son negocios mexicanos con su propia cuenta de Stripe en México. Mesita opera con dinero real desde el 6 de diciembre de 2026. Abajo va cómo funciona hoy y 18 preguntas numeradas en siete grupos; otro texto trae 21 más sobre un cambio previsto, con un borrador. Buscamos una respuesta por escrito a cada número, los textos que debamos cambiar y cualquier registro o trámite que necesitemos, con un plazo. Le agradeceríamos una cotización antes de empezar. Gracias.

**English.** Hello. I am writing about Mesita (mesita.ai), an app where guests buy prepaid credit at a restaurant and spend it there. It is run by Canzeco, a Delaware company; the restaurants are Mexican businesses with their own Stripe accounts in Mexico. Mesita has run with real money since 6 December 2026. Below is how it works today and 18 numbered questions in seven groups; a second text has 21 more on a planned change, with a draft. We want a written answer to each number, any wording we must change, and any registration we need, with a deadline. A quote before you start would be appreciated. Thank you.

## How Mesita works (read this first)

- **Who.** Canzeco, a Delaware company, runs Mesita. Mesita's Stripe platform account is in the US. Each restaurant ("place") connects its own Stripe account in Mexico to Mesita (Stripe Connect).
- **Live.** Stripe runs in live mode since 2026-12-06. The first real voucher at a real place has not been read back yet (MESITA-3279).
- **The place is the seller.** Every guest charge (a voucher, a card bill, an accepted bid) is a direct charge on the place's own Stripe account. The place is the merchant of record (Pato, 2026-12-11, MESITA-6459). The guest's money lands with the place; Mesita never receives or holds it.
- **Prepayments.** A guest buys credit at one place in advance: a voucher (Small MX$200 +10% bonus, Big MX$2,000 +20%, [Vouchers](../vouchers/README.md)) or an accepted bid, an offer the guest makes and the place accepts ([Bids](../bids/README.md)). There is no cashback and no money off the bill. A bill can also be paid by card through Mesita where the place switched it on ([Pay bill](../pay-bill/README.md)).
- **"Discounts" button.** A place's card on Home shows it while it sells a voucher. It leads only to buying one; the "discount" is the bonus credit.
- **Credit is the place's debt.** Credit is spendable only at that place, at the table, through the waiter. It is never cash, cannot be withdrawn and never expires. Mesita keeps the record (an append-only ledger); the debt is the place's, as the owner's signed Commerce account says ([Sign the Commerce account](../credit-lines/sign-the-commerce-account.md)).
- **Balance limit.** Mesita caps how much prepaid balance a place's guests may hold at one moment. The owner signs the Commerce account once (the master contract, in the app, no DocuSign); it names no amount. Then the owner requests US$1,000 or US$10,000 with one click and Mesita approves it. The limit only grows while the account is open ([Balance limit](../credit-lines/README.md)). **The three drafts still write US$10,000 into the text: it should move out of the contract** (Pato, 2026-12-18).
- **Credit can be sent.** A guest can send part of their credit at a place to a friend as a one-time link, still spendable only there. It is on in live mode since 2026-12-17, with this list open ([Gifts](../gifts/README.md)).
- **Mesita's fee** ([Mesita's fee](../pricing/mesitas-fee.md)). 5% of a voucher's price, 5% of the card part of a bill paid by card through Mesita (never the tip, never the part paid with credit), 10% of an accepted bid's price (the sale Mesita brought); never of the bonus. It is taken at the charge: Stripe splits it off as Mesita's application fee, the place receives the rest at once, and in Mesita's model Mesita pays Stripe's card fee. Example: on a MX$200 voucher the place gets MX$190 and Mesita MX$10. The fee is switched off today until a live test passes: on 2026-11-08 Stripe refused an application fee from Mesita's US platform on a Mexican account. Until then the place keeps the whole price.
- **What a place pays Mesita directly.** Adding a place Mesita does not list yet: US$20, one time, or nothing more when it is added with Premier ([The paid add](../creation/paid-add.md)). Premier, a visibility plan: US$200 for one year, paid once, never renewing ([Pricing](../pricing/README.md)). Both are charged on Mesita's own Stripe account.
- **Referral codes.** Anyone, often an influencer, can take a code from Mesita and share it. A place that pays with it gets 20% off adding the place and its first Premier year, and the referrer earns 50% of what the place actually paid for either one (US$8 on a US$16 add, US$80 on a US$160 year). Mesita pays it to the referrer's own bank account in Mexico, through Stripe, once bank payouts open; refunds and disputes take it back ([Referrals](../referrals/README.md)).
- **No refunds.** The checkout says "Credits are not refundable." Mesita makes none, for any reason: no app has a refund button. A place can refund a charge in its own Stripe dashboard, and a guest can dispute it with their bank ([Disputes and refunds](../disputes-and-refunds/README.md)). Planned, not live: a terminated Commerce account gets a Refund ([Termination](for-the-lawyer-termination.md)).
- **A place can close.** Mesita hides it and stops its sales. No money moves: the credit its guests still hold stays the place's debt to them, and Mesita neither collects it nor pays it back ([Closing a place](../closure/closure.md)). Planned, not live: ending the place's selling account makes that debt Mesita's to claim ([Termination](for-the-lawyer-termination.md)).

## The questions

**A. Does Mesita need a license?**

1. With this setup (the money goes straight to the place, Stripe splits off Mesita's fee at each charge, and Mesita keeps the record), does Mesita need any license or registration in Mexico (Ley Fintech, CNBV, Banxico, CONDUSEF)?
2. Is credit that is spendable only at one place, never cash and never withdrawable, outside "fondos de pago electrónico"?
3. Guests can send credit to a friend, still spendable only at that place. Does that change the answer to 2? It is sendable at once: who covers a stolen card?

**B. Credit and the guest**

4. Is a voucher with a bonus the place's gift card under consumer law (PROFECO)? What must the guest terms say, and who must say it: the place, Mesita, or both? A MX$10,000 voucher with a +50% bonus may come back ([Not built, and gone](not-built-and-gone.md)): what would it need that Small and Big do not?
5. Credit never expires today. May it expire, and may the bonus expire on different terms from the price paid? Is there a minimum period?
6. A place closes or leaves Mesita while guests still hold credit. The credit stays the place's debt; Mesita refunds nobody today and does not back the debt itself. Is that lawful? (Planned change: 19 to 42.) What must a guest be told before buying?
7. A guest wants prepaid money back, and neither Mesita nor the checkout offers a refund. What route must exist, and who owes it?
8. A guest deletes their account while holding credit. May the whole balance be cancelled, or must the money they paid be returned, and by whom?
9. Anti-money-laundering: does selling prepaid vouchers count as a "vulnerable activity" (prepaid cards, vales, monederos)? Above what amount? Big is MX$2,000 a voucher, and a guest can hold several.
10. **"Credits are not refundable."** Does this line (under Buy Credits and on the voucher ticket) hold under PROFECO? If not, what may the checkout say? The same for the "no refunds" line on what a place pays Mesita (adding a place, Premier): a bank can reverse a card payment whatever the checkout says ([Referrals › Open questions](../referrals/open-questions.md)).

**C. Tax and invoices for the place's sales**

11. A bill is paid partly or wholly with credit. Who issues the factura (CFDI), for what amount, and when: when the voucher is sold or when the credit is spent? How is the bonus treated?

**D. Data**

12. A charge runs on the place's own Stripe account, so the place's Stripe dashboard shows it and the card details Stripe keeps. Mesita's Business screens show the place each paying guest's first name, photo and a per-place code. What must the privacy notice say about sharing guest data with the place?

**E. The place's agreement**

13. **Closure.** The Commerce account has no closure clause. It says the guests' credit is the place's debt and that credit already sold stays owed and honoured, but not what the place must do about it when it closes. What must it say? Does Mesita have any duty to the guests of a closed place, such as telling them or helping them claim?
14. **The first places.** Can the first places run on the Commerce account as signed in the app, with no DocuSign? What else must the agreement with the place say?
15. **One signature, one click per limit** (MESITA-6703, MESITA-7407). The owner signs the Commerce account once, with no amount in it. Each balance limit is requested with one recorded click that accepts its terms, with no new signature, and Mesita approves it. The amount in the place's currency is fixed later, at the rate of the day the limit goes live. The click stores the amount in US dollars, the person, the time, the IP address, the browser and the version of the terms. Is that legally enough in Mexico and in the US? If not, what does each limit need (a signature, a notice, a different text)?

**F. Mesita's own income**

16. **The fee taken at the charge.** Canzeco, a US company, takes its 5% or 10% from charges on Mexican places' Stripe accounts. Does Canzeco need an RFC or a Mexican entity, must it charge IVA on its fee, and is it a "digital intermediation platform" that must withhold IVA or ISR from places? The same for adding a place and Premier, which Mexican businesses pay to Canzeco in US dollars: what invoice must they get?
17. **Referral commissions.** Mesita pays 50% commissions to referrers, many of them individuals (influencers) in Mexico, by a payout from Mesita's Stripe balance to their bank account. How are they taxed: must Mesita withhold, collect a CFDI from the referrer, or report the payments? Does the program need terms beyond what the app shows ([The commission](../referrals/commission.md))?

**G. Merchant of record**

18. The place is the seller of every voucher, card bill and bid, but the guest buys inside Mesita's app, under Mesita's name. Is the place clearly the merchant of record? What must the checkout and the receipt show so it is (the place's legal name, RFC, Mesita as intermediary)?

## What we need back

- A written answer under each number, 1 to 18 (19 to 42 in the second text): yes or no first, then what to change.
- The exact wording to use where a text is wrong: the checkout lines (10), the guest terms (4, 5, 6), the privacy notice (12), the Commerce account (13, 14, 15).
- Every registration, license or tax step Canzeco or a place must take (1, 9, 16, 17), with a deadline and whether it blocks selling now.
- Which answers block what already runs: those come first.
- On request: the Commerce account terms, the balance limit terms and screenshots.

## Answers

None yet. When Pato pastes the lawyer's answers on MESITA-3274, an agent writes each one here under its number, with the date, and changes the topics it touches (the checkout copy, the Commerce account terms, the balance limit request, sending in live mode, Closure, referral terms).
