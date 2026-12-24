# Mesita Thesis 1.2

**Future sales, paid today.**

Mesita is the global discovery and prepayment platform for restaurants and cafés. For guests: **Discover more and pay less.** For places: **Get discovered and get prepaid.**

A draft, not published (MESITA-7787). This version sets the structure, one short section each; the ideas are developed in later versions, listed at the end. How Mesita works today is in [`docs/`](../docs/README.md); the deck outline is [the pitch](pitch.md).

## The problem

A restaurant pays first and is paid after. Rent, staff, gas and electricity are owed whether the room is full or empty, and the food is bought before anyone orders it. The money comes in only when guests do.

The usual ways to get money ahead do not fit. A loan comes with fixed payments, which are hardest to make in the slow month they were meant to cover. Selling a share of the business costs the owner part of it. Neither brings a customer. A place needs cash and customers, and today it gets them apart.

## Mesita Capital

Mesita Capital is the product this thesis rests on. Mesita pays a place today for food and drinks it will serve later, at two for one: for each dollar Mesita pays, the place owes two dollars of credit. The place then sells that credit to guests through Mesita, and most of what guests pay goes to Mesita. The guests come to spend it. That is the line: future sales, paid today.

It is designed as a purchase of future sales, not a loan. Whether the law reads it that way is open. While its account with Mesita is open, the place owes food and drinks, not money, so there is no interest and no fixed payment in a slow month. The cost to the place is the discount: two dollars of menu price for each dollar it receives.

A place can afford that on guests it would not otherwise have served, because most of its costs are fixed. Once the room is open and the staff is in, serving one more guest costs the ingredients and little else. So the credit costs the place what it takes to serve it, which is less than its menu price. **To fill:** what one dollar of credit costs a place to serve.

It is not offered yet. Mesita Capital is built and switched off, and no place has been funded. The model itself is not new: inKind, in the United States, says it buys food and drink credit from restaurants at about two for one and resells it to diners.

## What it stands on

Mesita Capital needs two things underneath it, and Mesita built both first. Both are live.

The first is discovery. Guests find places on one map, on the phone and on the web. These are the guests the credit is sold to. Without them, credit bought from a place has no buyer.

The second is prepayments. A guest pays a place before the visit and receives more to spend there than they paid. A voucher adds 10% or 20%. A bid, sent to two or more places and taken by the first to accept, adds 30% or 40%. Each payment is charged on the place's own Stripe account, and Mesita never holds it. This is Prepaid Sales, where the guest is the one who pays ahead. In Mesita Capital, Mesita is.

Mesita earns nothing today from what guests pay places. Its only income is two single payments: US$20 to add a place and US$200 for one year of Premier. The model has one fee, 5% of a voucher, an accepted bid or a bill paid by card. It is built and not charged: Stripe refused that fee from Mesita's United States account on a place's Mexican account.

Mesita Capital is planned as the main revenue: the difference between what Mesita pays a place and what it receives as the credit sells. With today's settings, the guest gets a third more credit than they pay and the place keeps 10% of each sale. As an example in dollars: Mesita pays US$10,000 for US$20,000 of credit; guests buy that credit for US$15,000; the place keeps US$1,500 and Mesita receives US$13,500, if all of it sells and none is refunded. These are settings, not results, and Mesita runs in Mexican pesos today. Mesita's share is collected the same way as the 5% fee, so it meets the same refusal from Stripe.

## How it is funded

Mesita uses two kinds of money and keeps them apart. Equity pays for the company: the platform, the team and the go-to-market. That is money that can be lost. What Mesita pays places ahead comes from debt, not from equity. The line between them will not always be sharp, but it is the rule, because it keeps Mesita's own risk separate from the risk of the credit it buys. An investor owns part of the company. A lender would be paid back only from what guests pay for the credit, so it depends on guests buying across many places, not on any one place.

The rule Mesita wants is that the place carries the loss when it closes or its credit sells slowly. That rule is not in the contract or in the product yet. As built, it is the opposite: a place whose account ends owes nothing for credit that was not sold, and what Mesita paid stays paid. And a place that has closed may not be able to pay whatever the contract says. So today the limit Mesita sets on each place is what protects Mesita and its lender, and it is untested. How far a place can carry the loss before the law reads the purchase as a loan is a question for a lawyer.

inKind reports that it has paid restaurants more than US$1 billion, with financing from Citi and Liberty Mutual Investments among others. Those are its claims about itself, and Mesita has not checked them.

## The path

Mesita gets there in four stages. Each one has to prove something before the next source of money opens.

Stage 1 is today: Discovery and Prepaid Sales. Guests pay places directly, so Mesita pays nothing ahead; the guest carries the risk that a place closes. This stage has to prove that guests buy credit and come to spend it. The go-to-market belongs here, and it is tactics: places come first, each place brings its own regulars, and Rewards, a free loyalty card that counts visits, is the way in.

Stage 2 is a first small book of Mesita Capital, on a small first debt. The book is the credit Mesita has bought from places and not yet sold. This stage has to prove that the credit sells, that guests come to spend it, and that a place is better off with the cash ahead. It also has to measure how many of those guests the place would not otherwise have had. This first debt is the hardest money to get, because a lender wants to see a book perform before it lends against one. Who funds the first book if no lender will is open.

Stage 3 is a credit line secured by the credit Mesita has bought. It has to prove that the credit sells on time across many places.

Stage 4, at scale, is bonds: a bank issues them and sells them to investors. It has to prove that the book behaves the same way over years and across cities. This is a preference, not a plan. **To fill:** the size of book a bond needs.

## What is not proven, and what Mesita will not build

Nothing has been funded. Mesita Capital is switched off, and no debt is raised. Neither the 5% fee nor Mesita's share of a Mesita Capital sale can be collected in Mexico until Stripe allows it or another way is built. The rule that the place carries the loss is not written. The legal form is open. Nothing is measured: not how much credit is bought by guests a place did not already have, and not at what hours it is spent. And all of it needs guests on Mesita first.

Mesita will not build more than this. It will not become a payments, marketing or operations suite, or software to run a restaurant. It solves one problem: a place is paid ahead for food and drinks, and guests come to eat and drink them. Mesita means to solve that one better than anyone.

## Where we are

We are raising capital: a pre-seed. It pays for the company, not for what Mesita Capital pays places. This document describes a plan. It is not an offer of securities, and nothing in it is a forecast.

## Versions

Each version is one merged change to this file. Earlier texts are in the file's git history.

| Version | Date | What changed |
|---|---|---|
| 1.2 | 2026-12-24 | A bid adds 30% or 40%, no longer 50% or 60%. |
| 1.1 | 2026-12-24 | Amounts are in dollars, not pesos. |
| 1.0 | 2026-12-24 | The first numbered version. The line is "Future sales, paid today." The thesis is centred on Mesita Capital, with discovery and prepayments underneath, four stages, and the rule that equity pays for the company and debt for what is paid to places. Structure only. |
