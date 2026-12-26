# For the lawyer: termination

The second part of [For the lawyer](for-the-lawyer.md) (MESITA-3274), sent with it. It asks about a change that is planned and not live today. Today Mesita refunds nobody and collects nothing when a place closes; the first part says so. The answers go here under numbers 19 to 46, and the first part keeps 1 to 18. Nothing here is legal advice.

## The contract

We wrote the whole contract and ask the lawyer to review it, not to write it: one for [Mexico](draft-contract-mexico.md), one for the [United States](draft-contract-united-states.md) and one for [Canada](draft-contract-canada.md) (Pato, 2026-12-17, MESITA-7251). Send the three with this text. The business rules and the clause numbers are the same in all three, because one app runs them; only the law, the language, the currency and what each law requires change. Every deadline, rate, law and court is a blank, `[____]`. A restaurant signs the one for the country it is in.

What it does, and how it differs from what is built today:

- **One natural person owes the debt,** personally and in full (Pato, 2026-12-17, MESITA-7241). Today's app has the restaurant's owner sign for the place, with no personal debt.
- **It opens in plain words.** The first section says what Mesita is and gives the deal with an example: credit sold upfront, repaid in food and drinks at normal menu prices. It calls Mesita a technology platform and never a fintech, until you answer question 20.
- **Money only at the end.** While the account is open the person pays the debt by honoring the credit. They owe money for it only if the account ends with unspent credit (clauses 3.1 and 9).
- **Claims and unclaimed credit** are in clause 16, new in version 0.3 (MESITA-7255). The person covers claims against Mesita over the restaurant, outside the debt and the limit; what Mesita can owe is capped; and someone hands over unclaimed credit where the law asks.
- **No company is named.** The contract says it does not release the company that runs the restaurant.
- **The person signs through Docusign,** which also checks their ID and a selfie. Today's signature is Mesita's own.
- **The limit is US$10,000** per restaurant, the bonus included. It is the same for every restaurant at the start and can change later: Mesita may lower it alone, and raising it needs a short signed amendment (clauses 4.3 and 4.4).

**The guest terms** are written too: [Spanish](draft-guest-terms-spanish.md) and [English](draft-guest-terms-english.md) (Pato, 2026-12-17, MESITA-7246). Send them with the contract. They say the restaurant sells the credit and owes it, and that Mesita does not owe it, guarantee it or pay it.

## The planned change (not live)

- **Two lives.** A place is the restaurant on Google and on Mesita. Its Commerce account is what lets it sell: its Stripe connection, its signed terms, its balance limit and the credit its guests hold. A place can have many Commerce accounts over time and one current one.
- **Terminate.** The owner or Mesita staff can end a Commerce account for good. It cannot be undone. Selling on it stops and the amount owed is fixed.
- **The debt is owed to Mesita.** On termination the restaurant owes the whole amount to Mesita, which claims it in its own name. The contract says so from the start.
- **Who is liable.** One natural person, who signs the contract and owes the debt. What is built and off is an earlier design, a person who signs beside the owner from a link ([The guarantor](../credit-lines/the-guarantor.md)).
- **The restaurant pays Mesita** in full through a Stripe Checkout, plus Stripe's fee. Paying late costs more. No number is set: the charges, interest and deadlines are parameters per country.
- **Mesita pays the guests.** It pays only after the restaurant has paid it, and only guests who added their bank account. It never advances money. Staff press Pay by hand. The payment runs through Stripe Global Payouts, which Stripe has not approved yet.
- **The word is Refund.** Each guest gets one Refund ticket per terminated account. It is not a refund of the original sale: the money goes through Mesita under the contract debt.
- **The amount is the credit at face value,** bonus included. Whoever holds the credit is paid, bought or gifted. The other option is to return only what the guest paid.
- **If the restaurant does not pay,** staff send the case to a collection agency or a law firm by hand, with a case file they download: the contract, its signatures, the debt as totals, the notices and the payments tried, and no guest's data ([In collection](../credit-lines/collection.md)). There is no link to an agency. If the agency says the money cannot be recovered, Mesita does not pay it in the restaurant's place: staff write that down and each guest is told, in the app, "We tried to get this money from the restaurant and couldn't, so we can't pay you. We're sorry." The restaurant still owes the debt.
- **Another account.** The same place may open a new one when the debt is paid and Google says the place is open. A person, the same or another, signs a new contract.
- **Currency.** The restaurant pays in pesos, Mesita's Stripe account holds US dollars, and guests are paid in pesos. Two conversions can leave the pot short. Who covers it is not decided.

## The questions

**H. Termination, the person liable and the Refund**

19. On termination the restaurant owes the whole amount to Mesita, which claims it in its own name. Does this hold in Mexico? What wording does it need?
20. Mesita receives that money and pays the guests. Does this make Mesita a regulated payments business, in Mexico or in the US? Question 1 assumed Mesita never holds the money.
21. One natural person owes the debt personally, as their own obligation and not as a guarantor (clause 3). Does that wording hold in Mexico, the US and Canada? Is *obligado solidario* right beside it, and do we also need a *pagaré*?
22. How much can Mesita charge for late payment (interest, collection charge, legal costs) without a court reducing it?
23. Does Mesita owe guests anything if the restaurant never pays? Question 6 asks the same for a closed place today.
24. The app calls it a "Refund". Is that a problem, given that Mesita was not the seller? Question 10 covers "Credits are not refundable."
25. Do guests get back the full credit with the bonus, or only what they paid?
26. What happens to money a guest never claims, and after how long? The same for an influencer's commission.
27. If an agency recovers only part, how is it shared among guests?
28. **Who the person is.** Docusign checks their official ID and a selfie, and they sign through Docusign. Is that enough to claim from them in Mexico, or is a NOM-151 certificate or another kind of signature needed? What else must be recorded (CURP, RFC, address), and how must it be kept?
29. The contract names no company and asks for no proof that the person owns the restaurant. Is it still good against the person? Can Mesita also claim from the company that received the money, without it having signed?
30. The ID check and the signature are one step in Docusign. May the contract be signed days after the ID was checked, or must both happen together?
31. The person sells or leaves the restaurant without ending the account. Does clause 11 keep them liable for credit sold before, and for credit sold after?
32. What happens if the person dies? Deleting their Mesita account keeps the contract and the signature: is that allowed?
33. If the person had no power to act for the restaurant, does their personal debt still stand?
34. Canzeco is a Delaware company and the restaurants are in Mexico, the US or Canada. There is one contract for each country. Which law and which courts go in each: which state in the US, which province in Canada? Which language counts in each, and does Quebec need French (no French text is written yet)? Does any clause that is the same in the three break the law of one of them (for example, credit that cannot be exchanged for cash)?
35. When the money cannot be recovered, may Mesita tell the guest so and pay nothing? Are the words above safe, or must they say something else (for example, that the guest can still claim from the restaurant)? Must anything be proved first?
36. The person is married. In each country, when must the spouse also sign, when may Mesita not ask for it, and what happens if they did not?
37. Clause 9 says that paying Mesita counts as paying the guests. Does that bind guests who never signed this contract, and what must the guest terms say so that it does?
38. The guest terms say Mesita does not owe, guarantee or pay the credit (clauses 5.2, 5.7 and 9). Does that hold in Mexico, the US and Canada when the guest buys inside Mesita's app? What can a consumer still claim from Mesita?
39. How must a guest accept the terms: is the line at sign-up enough, or is a tick needed at the first purchase? From what age may a guest buy?
40. Clause 16.1 makes the person pay what a claim over the restaurant's food, service, taxes or credit costs Mesita. It has no cap and sits outside the US$10,000 limit, because no company signs. Does it hold against a natural person in each country? Should it have a cap, or should the company sign this part?
41. Clause 16.2 caps what Mesita owes the person. How many months of fees is reasonable, and what can it not limit?
42. In each country, does the law require unspent credit, or money a guest never claims, to be reported or handed over? When, to whom, and is that the restaurant's duty or Mesita's (clause 16.3)? Question 26 asks how long.

**I. Asked on 2026-12-26 (MESITA-8052, MESITA-8057)**

43. After 30 days unpaid, Mesita hands the claim to a collection firm, Debitura. May Mesita sell the claim, or only hire the firm to collect it? What must the contract say for either?
44. The amount owed goes up when it goes to collection, to cover the firm's fee and the legal cost. By how much may it, in each country? Question 22 asks the same for late payment.
45. We want to call what the restaurant owes a compensation, not a debt or a loan. Does the word change anything, and is it safe?
46. Three agreements instead of one: a base **Merchant agreement** for a restaurant that only sells its own credit, with no personal guarantee, and one each for Advance and Growth, where Mesita pays the restaurant ahead and the owner gives a personal guarantee. Does a personal guarantee make an advance purchase read as a loan? Can the base agreement drop the person who owes the debt (clause 3)?

## What we need back

- A written answer under each number, 19 to 46: yes or no first, then what to change.
- Every `[____]` in the three draft contracts filled in, any clause corrected, and the guest terms.
- Every registration or license this needs (20), with a deadline.
- Which answers block the plan, so those come first.
