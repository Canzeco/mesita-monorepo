# For the accountant

The brief Pato sends a Mexican accountant (contador) about invoices (CFDI) and tax on Mesita's money (MESITA-6701). It is ready to forward as it stands: the cover note, how Mesita works with one worked example per flow, the questions, and what we need back. Nothing here is tax advice. The Answers part stays empty until Pato pastes the accountant's answers on MESITA-6701; an agent then writes each answer here and changes the topics it touches. The legal questions (licences, PROFECO, anti-money-laundering) are the lawyer's ([For the lawyer](../credits/for-the-lawyer.md)).

## Cover note

**Español.** Hola, le escribo por Mesita, una app para restaurantes en México. La empresa es Canzeco Inc, una sociedad de Delaware (EE. UU.) sin establecimiento en México por ahora. Los cobros a los comensales se hacen con Stripe Connect directamente en la cuenta Stripe de cada restaurante, que es el vendedor; Mesita retiene su comisión en el mismo cobro. Además Mesita vende directamente dos servicios a negocios mexicanos y paga comisiones a personas que nos recomiendan. Necesitamos saber quién emite qué CFDI a quién y cuándo, cómo se trata el IVA y si aplican retenciones de plataformas digitales, antes de construir la facturación. Abajo va cómo funciona, con ejemplos en pesos, y las preguntas numeradas. ¿Podría respondernos por número y decirnos sus honorarios?

**English.** Hello, I am writing about Mesita, an app for restaurants in Mexico. The company is Canzeco Inc, a Delaware (US) corporation with no establishment in Mexico for now. Guests are charged through Stripe Connect directly on each restaurant's own Stripe account, and the restaurant is the seller; Mesita takes its fee out of the same charge. Mesita also sells two services directly to Mexican businesses and pays commissions to individuals who refer them. Before we build invoicing we need to know who issues which CFDI to whom and when, how IVA applies, and whether the digital-platform withholdings apply. Below is how it works, with examples in pesos, and numbered questions. Could you answer by number and tell us your fee?

## How Mesita works today

- **The restaurant is the seller.** Every guest payment is a direct charge on the restaurant's own Stripe account (Stripe Connect). The money lands with the restaurant, never with Mesita. Mesita's fee is split off that same charge by Stripe as an "application fee" and goes to Mesita's Stripe account at once. Nothing is invoiced or charged to the restaurant later. Planned, not live: when a restaurant ends its selling account it pays Mesita the credit its guests hold ([Termination](for-the-accountant-termination.md), questions 18 to 21).
- **Mesita pays Stripe's card fee**, not the restaurant (in Mexico about 3.6% + MX$3 plus IVA per card charge). Stripe bills it to Mesita.
- **The rates.** 5% of a voucher's price, 5% of the part of a bill paid by card through Mesita (never the tip), 5% of an accepted bid. One rate for every sale (MESITA-7647; a bid's was 10% before). The bonus credit never carries a fee.
- **Credit.** A guest buys prepaid credit at one restaurant (a voucher or a bid). It is spent only there, at the table, never cash, never withdrawn, never expires. The restaurant adds bonus credit on top, which it honours in food.
- **Status.** Today the restaurant still pays Stripe's card fee: its Stripe account is created that way, and accounts where Mesita pays it wait for a Stripe test. The fee switch is built and off: Stripe refused, in live mode, a fee from Mesita's US platform on a Mexican account (MESITA-6645). No real restaurant has sold through Mesita yet, so no invoice has been issued and nothing is owed.

### Flow 1: a MX$1,000 voucher

A guest buys MX$1,000 of credit at a restaurant (five Small vouchers of MX$200, each +10%, [Vouchers](../vouchers/README.md)).

| Line | Amount |
| --- | --- |
| The guest's card is charged, on the restaurant's account | MX$1,000 |
| Mesita's fee (5% of the price) | MX$50 |
| The restaurant receives at once | MX$950 |
| Stripe's card fee, paid by Mesita out of its MX$50 | about MX$45 |
| The guest's credit at the restaurant | MX$1,000 now + MX$100 bonus 3 hours later = MX$1,100 |

Later the guest eats MX$1,100 of food there and pays the bill with that credit; no money moves at that meal and Mesita takes no second fee.

### Flow 2: a MX$500 bill paid by card, plus a MX$50 tip

At the table the waiter types a MX$500 bill and a MX$50 tip; the guest pays from the phone with a saved card ([Paying by card through Mesita](../pay-bill/paying-by-card.md)).

| Line | Amount |
| --- | --- |
| The guest's card is charged, on the restaurant's account | MX$550 |
| Mesita's fee (5% of the MX$500 bill, never the tip) | MX$25 |
| The restaurant receives at once (bill less fee, plus the whole tip) | MX$525 |
| Stripe's card fee, paid by Mesita | about MX$26 |

When a guest pays part of a bill with credit, only the card part carries the 5%: the credit part already paid its fee when the voucher was sold. A bill paid with credit only, or at the table in cash or by the restaurant's own terminal, carries no fee.

### Flow 3: a MX$2,000 accepted bid

A guest offers MX$2,000 (a Big Bid, at a fixed +60% bonus) for credit to several restaurants Mesita brought them to; the first to accept is paid ([Bids](../bids/README.md)).

| Line | Amount |
| --- | --- |
| The guest's card is charged, on the restaurant's account | MX$2,000 |
| Mesita's fee (5% of the price) | MX$100 |
| The restaurant receives at once | MX$1,900 |
| Stripe's card fee, paid by Mesita | about MX$90 |
| The guest's credit at the restaurant | MX$2,000 now + MX$1,200 bonus 3 hours later = MX$3,200 |

### Flow 4: what Mesita sells directly

These are charged on Mesita's own Stripe account, in US dollars, to a restaurant or to whoever adds it ([Pricing](README.md)):

- **Premier**, US$200 for one year, paid once, never renewing: the restaurant shows higher in the app with a "Premier" label.
- **Add a place**, US$20, once: listing a restaurant Mesita does not list yet.

### Flow 5: referral commissions

Any individual can share a referral code ([Referrals](../referrals/README.md)). A buyer who uses it gets 20% off; the referrer earns 50% of what was actually charged, for adding a place and for Premier alike. Example: Premier with a code costs US$160; the referrer earns US$80. Adding a place with a code costs US$16; the referrer earns US$8. Mesita pays it from its own Stripe balance straight to the referrer's Mexican bank account (Stripe Global Payouts); the referrer has no Stripe account. Not open yet: until Stripe approves Mesita, commissions are recorded and kept, and nothing has been paid. What Stripe asks a referrer for before it pays them is not known yet. A refund takes the commission back.

## The questions

**A. Who invoices whom**

1. **The guest's CFDI.** The restaurant is the seller. When a guest buys a MX$1,000 voucher, must the restaurant issue a CFDI at the sale, or only when the credit is spent on food? If at the sale, what kind (ingreso, anticipo), and how is it applied when the food is served? Today the checkout says "Need an invoice? Ask the restaurant directly."
2. **The bonus.** The guest pays MX$1,000 and gets MX$1,100 of food. Is the MX$100 bonus a discount, a gift, or something else for the restaurant's CFDI and its income?
3. **The card bill.** On Flow 2, the restaurant invoices MX$500 of food. Is the MX$50 tip outside its CFDI, and does it change anything that it travels on the same card charge?
4. **Public CFDI.** Most guests ask for no invoice. Is the restaurant's usual daily global CFDI (público en general) enough for these sales?

**B. Mesita's fee to the restaurant**

5. Canzeco Inc is a US company with no Mexican RFC. Can it give a Mexican restaurant a valid invoice for the fee (MX$50, MX$25, MX$100 above), or must it be a CFDI? If a CFDI is required, does Mesita need an RFC, a Mexican entity, or a representative?
6. Without a CFDI from Mesita, can the restaurant deduct the fee? What does it need to keep instead?
7. The fee is taken by Stripe out of the guest's charge, not paid by the restaurant. Is the restaurant's income the gross (MX$1,000) or the net (MX$950) for its own CFDI and taxes?

**C. IVA**

8. **On the fee.** Is Mesita's fee a digital service imported by a Mexican restaurant, so that Mesita must register with the SAT as a foreign digital-services provider and charge 16% IVA on top of the fee? Or does the restaurant self-assess IVA (IVA por importación de servicios)? Should our fee be quoted plus IVA?
9. **On prepaid credit.** When is IVA due on a voucher or a bid: at the sale (an anticipo) or when the food is served?
10. **On bonus credit.** Is IVA due on the MX$100 or MX$410 bonus food, which the guest did not pay for?

**D. Platform withholdings**

11. Does Mesita count as a digital intermediation platform under the Ley del IVA and the LISR (plataformas digitales de intermediación)? If so, must it withhold IVA and ISR from the restaurants' sales, or only report them, when the money never passes through Mesita and the restaurants are companies, not individuals?
12. Does it change if a restaurant is a person with business activity (persona física con actividad empresarial) rather than a company?

**E. Referral commissions to individuals**

13. Mesita (a US company) pays a Mexican individual a commission (US$80 in the example) by Stripe transfer. Must Mesita withhold ISR or IVA? What must the individual give Mesita (a CFDI, an RFC), and what must Mesita give them? Is there an amount below which nothing is required?
14. Is a commission paid to a Mexican company (an agency) different?

**F. Premier and Add a place**

15. Mesita sells Premier (US$200 for a year, one time) and Add a place (US$20, one time) to Mexican businesses and individuals, in dollars, on its own Stripe account. Must Mesita charge IVA, register with the SAT as a foreign digital-services provider, issue a CFDI or another receipt? Should the price shown include IVA?
16. Does the same answer cover a guest who pays for someone else's restaurant (a sponsor)?

**G. What to do now**

17. What is the simplest setup that is correct for a pilot with two or three restaurants: a Mexican entity, SAT registration of Canzeco Inc as a foreign provider, or something else? What does it cost to keep each month?

## What we need back

- An answer to each question, by number, with the rule it rests on.
- For each flow (1 to 5): the CFDI or receipt each party issues, to whom, for what amount, with what IVA and withholding, and when.
- What Mesita must register (RFC, SAT foreign-provider registration, a Mexican entity), how long it takes and what it costs.
- What the restaurant must be told in its agreement with Mesita, and what the guest must be told at checkout.
- Whether we may switch the fee on before that setup exists.
- Your fee to answer this, and to keep Mesita compliant each month.

## Answers

None yet. When Pato pastes the accountant's answers on MESITA-6701, an agent writes each one here under its number, with the date, logs it as a `decision:` on the issue, and changes the topics it touches ([Mesita's fee](mesitas-fee.md), the checkout's invoice line, the place's agreement).
