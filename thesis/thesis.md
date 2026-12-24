# Mesita Thesis 2.0

**Future sales, paid today.**

Mesita is the discovery and presales marketplace for restaurants and cafés. For guests: **Discover more and pay less.** For places: **Get discovered, get prepaid, and get capital.**

A draft, not published (MESITA-7788). Versions 1.0 to 1.2 set the structure; this one writes the argument out. The versions are listed at the end. How Mesita works today is in [`docs/`](../docs/README.md); the deck outline is [the pitch](pitch.md).

## The problem

A restaurant pays first and is paid after. Rent and wages are owed whether the room is full or empty, and the money comes in only when guests do. So a place needs two things, customers and cash, and today it gets them apart. It pays for advertising to be found. For cash it goes to a lender, whose fixed payments are hardest to make in the slow month they were meant to cover, or it sells a share of the business. Neither brings a customer.

The guest is alone too. They choose among hundreds of places with little to go on, and they pay the same price whether they commit a month ahead or walk in.

## The value that is lost

A restaurant has high fixed costs and a low marginal cost. Fixed costs are the ones owed whatever happens, mainly rent and wages. The marginal cost is what one more guest adds: the ingredients, and the gas and electricity to cook them. It is well under the menu price. **To fill:** what one dollar of menu price costs a place to serve.

A restaurant also sets one menu price for every hour, and an empty table tonight cannot be sold tomorrow. So on a slow night there are people who would have come for less than the menu price and still for more than the marginal cost. They do not come. That sale would have left both sides better off, and it never happens. Economists call this a deadweight loss: value that nobody receives, because the price that would have made the sale was never offered.

A place cannot recover this alone. If it lowers its price, it lowers it for every guest, including those who would have paid in full.

## The presale

A presale is a sale made before the visit. The guest pays today and receives more to spend at the place than they paid. The extra is the bonus. The place is paid early, by a customer who will come to spend it.

This is how Mesita goes after the lost value. The bonus is a lower price that leaves the menu as it is, and it can bring the guest who would not have come at full price. The same sale answers the place's other problem: the money arrives before the visit, not after. A presale works on two things at once, the sale that was not happening and the cash that came late.

## The balance

A bonus cannot choose who takes it, so every bonus a place gives sits on a balance. On one side are guests who would not have come. The bonus brings them, and the place earns more than the visit costs to serve. That is lost value recovered. On the other side are guests who were coming anyway. They take the bonus too, and nothing new is created: the same money moves from the place to the guest.

This is why "the market gains" and "the place gains" are different claims. A guest gains from every bonus. The market as a whole gains whenever any lost value is recovered. The place gains only when the first side weighs more than the second. The larger share of what is recovered is likely to go to the guest, who can choose among many places. A presale can recover all the lost value and still leave the place worse off, if guests keep more than was recovered.

Mesita serves the place's balance first. The reason is practical. A guest always gains from a lower price, so the guest's side needs no defending. A place that loses stops selling, and then there is nothing to buy. So Mesita does not aim for the largest gain for the market, or for the guest. It aims to set each bonus where the place's balance is best: large enough to bring a guest who would not have come, and no larger.

Two more things weigh on the place's side. The money arrives early, and a place joins for cash ahead more than for profit per sale: the bonus is what it pays for that cash, in food and drinks. And a guest who came for a bonus may come back at menu price.

## Discovery

Presales need buyers, and discovery is where they come from. Guests find places on one map, on the phone and on the web. Mesita builds each place's profile from several public sources, so one page says more than any single source, and it shows which places people like. The aim is to be where people decide where to eat and drink, with millions of places. A place can pay to be seen more: that is Premier, one payment for one year.

Discovery serves both sides. The guest discovers more, and the place gets discovered. Without these guests, a place's credit has no buyer.

## Presales

There are three forms, by who starts the sale.

A voucher is started by the place. The guest prepays and gets 10% or 20% more to spend there. The bonus is small, so the place gives up little on a guest who was coming anyway, and it gives a regular a reason to return.

A bid is started by the guest. The guest sends one prepayment to two or more places, with a bonus of 30% on the small size and 40% on the large one, and the first place to accept takes it. This form leans to the guest: if one place says no, another can say yes. The place's defence is that it chooses. It accepts when the sale is better than an empty table and refuses when the room is full. Regulars will bid too, and then the place faces a real loss: accept at a discount, or watch the visit go elsewhere. Mesita sets the bonus, and has lowered it from 50% and 60% so that a place gives up less on those guests. Whether bids leave places better off is the question the balance asks most sharply.

Mesita Capital is started by Mesita. Mesita pays a place today for food and drinks it will serve later, at two for one: for each dollar Mesita pays, the place owes two dollars of credit. The place then sells that credit to guests through Mesita, and most of what guests pay goes to Mesita. The guests come to spend it. That is the line: future sales, paid today.

Mesita Capital is designed as a purchase of future sales, not a loan. Whether the law reads it that way is open. While its account with Mesita is open, the place owes food and drinks, not money, so there is no interest and no fixed payment in a slow month. The cost to the place is the discount: two dollars of menu price for each dollar it receives. A place can afford that on guests it would not otherwise have served, because serving them costs it the marginal cost, not the menu price.

It is not offered yet. Mesita Capital is built and switched off, and no place has been funded. To a guest it is one more presale with a better price. It is the one part of Mesita that serves the place alone, which is why capital is in the place's line and not in the first sentence.

Vouchers and bids stand on the same base: each payment is charged on the place's own Stripe account, and Mesita never holds it.

## Why it is one marketplace

Discovery without a sale is a directory: it tells a guest where to go and earns nothing when they go. A presale without discovery has no buyers. Together, each feeds the other. Guests come for the information, their numbers make a bonus worth offering, and each presale gives a guest a reason to open Mesita again.

It is possible now because software can read the public sources and write a place's profile, which is what makes millions of places affordable to cover.

## How Mesita earns

Mesita earns nothing today from what guests pay places. Its only income is two single payments, both from discovery: US$20 to add a place and US$200 for one year of Premier.

From vouchers, bids and bills paid by card, the model has one fee: 5% of what the guest pays. It is built and not charged: Stripe refused that fee from Mesita's United States account on a place's Mexican account.

Mesita Capital is planned as the main revenue: the difference between what Mesita pays a place and what it receives as the credit sells. As built, the guest gets a third more credit than they pay and the place keeps 10% of each sale. As an example in dollars: Mesita pays US$10,000 for US$20,000 of credit; guests buy that credit for US$15,000; the place keeps US$1,500 and Mesita receives US$13,500, if all of it sells and none is refunded. These are settings, not results, and Mesita runs in Mexican pesos today. Mesita has since decided that the guest's bonus will be 30% or 40%, the same as a bid's; the product does not have that setting yet. Mesita's share is collected the same way as the 5% fee, so it meets the same refusal from Stripe.

## How it is funded

Mesita uses two kinds of money and keeps them apart. Equity pays for the company: the platform, the team and the go-to-market. That is money that can be lost. What Mesita pays places ahead comes from debt, not from equity. The line between them will not always be sharp, but it is the rule, because it keeps Mesita's own risk separate from the risk of the credit it buys. An investor owns part of the company. A lender would be paid back only from what guests pay for the credit, so it depends on guests buying across many places, not on any one place.

The rule Mesita wants is that the place carries the loss when it closes or its credit sells slowly. That rule is not in the contract or in the product yet. As built, it is the opposite: a place whose account ends owes nothing for credit that was not sold, and what Mesita paid stays paid. And a place that has closed may not be able to pay whatever the contract says. So today the limit Mesita sets on each place is what protects Mesita and its lender, and it is untested. How far a place can carry the loss before the law reads the purchase as a loan is a question for a lawyer.

The model is not new. inKind, in the United States, says it buys food and drink credit from restaurants at about two for one and resells it to diners. It reports that it has paid restaurants more than US$1 billion, with financing from Citi and Liberty Mutual Investments among others. Those are its claims about itself, and Mesita has not checked them.

## The path

Mesita gets there in four stages. Each one has to prove something before the next source of money opens.

Stage 1 is today: discovery, vouchers and bids. Guests pay places directly, so Mesita pays nothing ahead; the guest carries the risk that a place closes. This stage has to prove that guests buy credit and come to spend it, and it has to measure the balance. The go-to-market belongs here, and it is tactics: places come first, each place brings its own regulars, and Rewards, a free loyalty card that counts visits, is the way in.

Stage 2 is a first small book of Mesita Capital, on a small first debt. The book is the credit Mesita has bought from places and not yet sold. This stage has to prove that the credit sells, that guests come to spend it, and that a place is better off with the cash ahead. It also has to measure how many of those guests the place would not otherwise have had. This first debt is the hardest money to get, because a lender wants to see a book perform before it lends against one. Who funds the first book if no lender will is open.

Stage 3 is a credit line secured by the credit Mesita has bought. It has to prove that the credit sells on time across many places.

Stage 4, at scale, is bonds: a bank issues them and sells them to investors. It has to prove that the book behaves the same way over years and across cities. This is a preference, not a plan. **To fill:** the size of book a bond needs.

## A wider idea: pay first

This section is a view, not a plan. The lost value described above is not special to restaurants. A fitness class, a treatment room and a hotel room also cost their owner the same whether they are used or not, cannot be stored, and are sold at one list price. Wherever that holds, the same model can work. A platform that has the customers buys a business's unused capacity ahead, at a wholesale price, pays the business today, and resells that capacity to its users at a discount. The business repays with capacity it was wasting, not with cash it lacks. A bank lends and waits for the business to earn enough to repay. The platform brings the customers its repayment depends on.

The model is as strong as the lost value is large. Restaurants are the one case with a record. In its annual report for 2003, Rewards Network, in the United States, said it bought restaurants' food and drink credit in advance, typically for half the retail price. Fitness studios, salons, clinics and independent hotels have the same shape, and there it is a forecast. In fuel and cooking gas the product is most of the cost, so there is little lost value to recover and a discount could only be a few percent. Mesita applies the model to restaurants and cafés only, and it stays there until its own numbers confirm it.

## What is not proven, and what Mesita will not build

Nothing has been funded. Mesita Capital is switched off, and no debt is raised. Neither the 5% fee nor Mesita's share of a Mesita Capital sale can be collected in Mexico until Stripe allows it or another way is built. The rule that the place carries the loss is not written. The balance is not measured: Mesita does not know how much credit is bought by guests a place did not already have, or at what hours it is spent. And all of it needs guests on Mesita first.

Three results would prove the thesis wrong. Most credit is bought by guests who were coming anyway, so little lost value is recovered and places stop selling. Credit sells more slowly than Mesita pays for it, so the money runs out. Or the law reads the purchase as a loan. That has happened: in 2006 a federal court in California concluded in part that Rewards Network's transactions with restaurants were loans. The ruling was under appeal when the parties agreed to settle.

Mesita will not fix the balance by taking from the guest: no bonus that works only in quiet hours, and no bonus that expires. It will not become a payments, marketing or operations suite, or software to run a restaurant. It solves one problem: a place is paid ahead for food and drinks, and guests come to eat and drink them. Mesita means to solve that one better than anyone.

## Where we are

We are raising capital: a pre-seed. It pays for the company, not for what Mesita Capital pays places. This document describes a plan. It is not an offer of securities, and nothing in it is a forecast, except the section marked as a view.

## Versions

Each version is one merged change to this file. Earlier texts are in the file's git history.

| Version | Date | What changed |
|---|---|---|
| 2.0 | 2026-12-24 | The argument is written out: the lost value of one price for every hour, the presale, the balance and why Mesita serves the place's side first, three presales by who starts them, why discovery and presales are one marketplace, and what would prove it wrong. The place line gains "and get capital". Gas and electricity are a cost of one more guest, not a fixed cost. A section on the wider idea, pay first, is added as a view. |
| 1.2 | 2026-12-24 | A bid adds 30% or 40%, no longer 50% or 60%. |
| 1.1 | 2026-12-24 | Amounts are in dollars, not pesos. |
| 1.0 | 2026-12-24 | The first numbered version. The line is "Future sales, paid today." The thesis is centred on Mesita Capital, with discovery and prepayments underneath, four stages, and the rule that equity pays for the company and debt for what is paid to places. Structure only. |
