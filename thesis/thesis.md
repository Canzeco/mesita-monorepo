# Mesita Thesis 2.0

**Future sales, paid today.**

Mesita is the discovery and presales marketplace for restaurants and cafés. For guests: **Discover more and pay less.** For places: **Get discovered, get prepaid, and get capital.**

A draft, not published (MESITA-7788). How Mesita works today is in [`docs/`](../docs/README.md); the deck outline is [the pitch](pitch.md).

## The problem

A restaurant pays first and is paid after. Rent and wages are owed whether the room is full or empty, and the money comes in only when guests do. So a place needs customers and cash, and today it gets them apart. It pays for advertising to be found. For cash it takes a loan, whose fixed payments are hardest in the slow month they were meant to cover. The loan brings no customer.

The guest is alone too: hundreds of places, little to go on, and the same price whether they commit a month ahead or walk in.

## The value that is lost

A restaurant has high fixed costs and a low marginal cost. Fixed costs, mainly rent and wages, are owed whatever happens. The marginal cost is what one more guest adds: the ingredients, and the gas and electricity to cook them. It is well under the menu price. **To fill:** what one dollar of menu price costs a place to serve.

A restaurant also sets one menu price for every hour, and an empty table tonight cannot be sold tomorrow. On a slow night some people would have come for less than the menu price and still for more than the marginal cost. They do not come. Economists call this a deadweight loss: value nobody receives, because the price that would have made the sale was never offered. A place cannot recover it alone: a lower price is lower for every guest, including those who would have paid in full.

## The presale

A presale is a sale made before the visit. The guest pays today and receives more to spend at the place than they paid; the extra is the bonus. The bonus is a lower price that leaves the menu as it is, so it can bring the guest who would not have come at full price. And the place is paid before the visit, so one sale works on both problems: the missing sale and the late cash.

## The balance

A bonus cannot choose who takes it, so every bonus sits on a balance. On one side are guests who would not have come. The bonus brings them, and the place earns more than the visit costs to serve: lost value recovered. On the other side are guests who were coming anyway. They take the bonus too, and nothing is created: money moves from the place to the guest.

So "the market gains" and "the place gains" are different claims. A guest gains from every bonus. The market gains whenever any lost value is recovered. The place gains only when the first side outweighs the second. Most of what is recovered is likely to go to the guest, who can choose among many places, so a presale can recover lost value and still leave the place worse off.

Mesita serves the place's balance first. The guest's side needs no defending, and a place that loses stops selling. So Mesita aims to set each bonus large enough to bring a guest who would not have come, and no larger.

Two more things weigh on the place's side. The money arrives early, and the bonus is what the place pays for that cash, in food and drinks. And a guest who came for a bonus may come back at menu price.

## Discovery

Presales need buyers, and discovery is where they come from. Guests find places on one map, on the phone and on the web. Mesita builds each place's profile from public sources and shows which places people like. The aim is to be where people decide where to eat and drink.

## Presales

There are three forms, by who starts the sale.

A voucher is started by the place. The guest prepays and gets 10% or 20% more to spend there. The place gives up little on a guest who was coming anyway.

A bid is started by the guest. The guest sends one prepayment to two or more places, with a bonus of 30% on the small size and 40% on the large one, and the first place to accept takes it. This form leans to the guest: if one place says no, another can say yes. Regulars will bid too, and then the place must accept at a discount or watch the visit go elsewhere. Mesita lowered the bonus from 50% and 60% so that a place gives up less. Whether bids leave places better off is the question the balance asks most sharply.

Mesita Capital is started by Mesita. Mesita pays a place today for food and drinks it will serve later, at two for one: for each dollar Mesita pays, the place owes two dollars of credit. The place sells that credit to guests through Mesita, and most of what they pay goes to Mesita. That is the line: future sales, paid today.

It is designed as a purchase of future sales, not a loan; whether the law reads it that way is open. While its account is open, the place owes food and drinks, not money, so there is no interest and no fixed payment. It can afford the discount on guests it would not otherwise have served, because serving them costs the marginal cost, not the menu price. Mesita Capital is built and switched off, and no place has been funded.

Vouchers and bids are charged on the place's own Stripe account, and Mesita never holds the money.

## Why it is one marketplace

Discovery without a sale is a directory: it earns nothing when the guest goes. A presale without discovery has no buyers. Together each feeds the other: guests come for the information, their numbers make a bonus worth offering, and each presale is a reason to open Mesita again. It is possible now because software can write a place's profile from public sources, which makes millions of places affordable to cover.

## How Mesita earns

Mesita earns nothing today from what guests pay places. Its only income is two single payments: US$20 to add a place and US$200 for one year of Premier.

The model has one fee, 5% of a voucher, an accepted bid or a bill paid by card. It is built and not charged: Stripe refused that fee from Mesita's United States account on a place's Mexican account.

Mesita Capital is planned as the main revenue: the difference between what Mesita pays a place and what it receives as the credit sells. As built, the guest gets a third more credit than they pay and the place keeps 10% of each sale. In dollars: Mesita pays US$10,000 for US$20,000 of credit; guests buy it for US$15,000; the place keeps US$1,500 and Mesita receives US$13,500, if all of it sells. These are settings, not results. Mesita has since decided the guest's bonus will be 30% or 40%, as on a bid; the product does not have that yet.

## How it is funded

Mesita keeps two kinds of money apart. Equity pays for the company. What Mesita pays places ahead comes from debt, not from equity. An investor owns part of the company; a lender would be paid back only from what guests pay for the credit, across many places.

The rule Mesita wants is that the place carries the loss when it closes or its credit sells slowly. That rule is not written. As built, it is the opposite: a place whose account ends owes nothing for unsold credit. So today the limit Mesita sets on each place is its only protection, and it is untested.

The model is not new: inKind, in the United States, says it buys restaurant credit at about two for one and has paid restaurants more than US$1 billion. Those are its claims; Mesita has not checked them.

## The path

There are four stages. Each has to prove something before the next source of money opens.

Stage 1 is today: discovery, vouchers and bids. Guests pay places directly, so Mesita pays nothing ahead. It has to prove that guests buy credit and come to spend it, and it has to measure the balance. Places come first: each brings its own regulars, and Rewards, a free loyalty card, is the way in.

Stage 2 is a first small book of Mesita Capital on a small first debt. The book is the credit Mesita has bought and not yet sold. It has to prove that the credit sells and that a place is better off with the cash ahead. This is the hardest money to get, because a lender wants to see a book perform first.

Stage 3 is a credit line secured by the credit Mesita has bought. It has to prove that credit sells on time across many places.

Stage 4, at scale, is bonds, issued by a bank and sold to investors: a preference, not a plan. **To fill:** the size of book a bond needs.

## A wider idea: pay first

This section is a view, not a plan. The lost value is not special to restaurants. A fitness class and a hotel room also have costs that are mostly owed whether they are used or not, and cannot be stored. Wherever that holds, a platform that has the customers can buy a business's unused capacity ahead at a wholesale price and resell it to its users at a discount. The business repays with capacity it was wasting, not with cash it lacks.

Restaurants are the one case with a record: in its annual report for 2003, Rewards Network, a United States company, said it bought restaurants' food and drink credit in advance, typically for half the retail price. Elsewhere it is a forecast, and Mesita stays with restaurants and cafés until its own numbers confirm it.

## What is not proven, and what Mesita will not build

Nothing has been funded and no debt is raised. Neither the fee nor Mesita's share of a Mesita Capital sale can be collected in Mexico until Stripe allows it or another way is built. The balance is not measured. And all of it needs guests on Mesita first.

Three results would prove the thesis wrong. Most credit is bought by guests who were coming anyway, so places stop selling. Credit sells more slowly than Mesita pays for it, so the money runs out. Or the law reads the purchase as a loan. That has happened: in 2006 a federal court in California concluded in part that Rewards Network's transactions with restaurants were loans.

Mesita will not fix the balance by taking from the guest: no bonus that works only in quiet hours, and none that expires. It will not become a payments, marketing or operations suite, or software to run a restaurant.

## Where we are

We are raising capital: a pre-seed. This document describes a plan. It is not an offer of securities, and nothing in it is a forecast, except the section marked as a view.

## Versions

Each version is one merged change to this file; earlier texts are in its git history.

| Version | Date | What changed |
|---|---|---|
| 2.0 | 2026-12-24 | The argument is written out, from the lost value to what would prove it wrong. The place line gains "and get capital". Pay first is added as a view. |
| 1.2 | 2026-12-24 | A bid adds 30% or 40%, no longer 50% or 60%. |
| 1.1 | 2026-12-24 | Amounts are in dollars, not pesos. |
| 1.0 | 2026-12-24 | The first numbered version: the line, the structure, four stages. |
