# The Mesita thesis

**Empty tables become liquidity and customers.**

The argument Mesita makes to investors, in short. The full text is live at `/investors/thesis` in English and Spanish (its words are `guest.apps.investors.essay` in the landing's catalog, MESITA-7716); this file is the same argument a section at a time, where it is edited before the page changes. How Mesita works today is in [`docs/`](../docs/README.md); the deck outline is [the pitch](pitch.md).

## The problem

**A restaurant's costs do not move with its guests.** Rent, wages and gas are owed before the first guest sits. One more guest costs the food on the plate and little else. A seat cannot be stored: a table empty on Tuesday at five cannot be sold on Saturday. So an empty hour is pure loss, and almost any sale in it is a gain.

**One price for every hour.** The menu price has to pay for the whole week, so it is right on Saturday night and keeps the room empty on Tuesday afternoon. In that hour there are guests who would pay less than the menu and more than the cost of the food. Those meals never happen. Economists call it a deadweight loss.

**A restaurant cannot just lower the price.** Airlines and hotels move the price with demand. A restaurant cannot: its guests sit side by side, a printed discount becomes the price, and a public discount reaches the regulars who would have come anyway. So it holds its price and buys customers from ad networks and cash from lenders, two expensive purchases that do not help each other.

## What Mesita does

Three layers, each needing the one before: **discovery** (guests find places, and Memo, Mesita's agent, books the table), **prepayment** (a guest pays a place ahead and gets more to spend there than they paid, a private bonus in food that leaves the menu alone) and **the visit** (the credit pays the bill).

The money arrives before the guest does. One sale brings the restaurant the customer and the cash. It is a sale and not a loan: the restaurant owes meals, not money.

## Why guests come

A discount only works if someone is there to take it, so Mesita starts with what a guest needs on any night out: where to go, and a table. Every place Mesita can find is on one map from the first day, with the place doing nothing; the agent books by phone at any place that answers. Paying less comes third, shown to a guest who already found and booked there. The first two layers wait for no restaurant to sign. This is the part with the least proof: whether guests open Mesita on a night they are not looking for a discount is not known (MESITA-7721).

## Liquidity and customers come from two different sales

- **Liquidity comes from vouchers** (Buy Credits). The place offers two at a modest fixed bonus, spendable at any hour. A voucher suits a regular, who would have come anyway. It fills no empty table; it brings the regular's money forward by weeks, and the bonus is what the restaurant pays for that, in food.
- **Customers come from bids** (Bid Credits). The guest makes the offer, to several places at once, and only a place with room accepts. This is the sale that fills the empty table.
- **A third sale is planned:** Forward Sales, where the buyer is Mesita.

## Why a bid is an auction

Only the restaurant knows how empty it is right now. Only the guest knows what tonight is worth to them and where else they would go. An auction lets both show it by what they do.

- **The guest moves first.** A guest prepays and sends the money, as one offer, to at least two places. The first to accept wins the guest and the money.
- **At least two places.** A guest who names one was going there anyway, and the bonus would be a gift.
- **It is prepaid.** Money makes the offer binding, so a second place cannot be named only as pressure.
- **First to accept wins.** Dinner is tonight; nobody at a restaurant has time for rounds.
- **The bonus is fixed by the bid's size.** The first version let it fall over an hour, which also finds the price. The live one is fixed: simpler to read and to answer, and it leaves the size of the bonus to Mesita.

The same bid is a gain on an empty table and a loss on a full one, because on a full one it pushes out a guest paying in full. Only the restaurant knows which hour it is, so it is asked and never told.

## Forward Sales

Not available yet (it was "Mesita Resale" until MESITA-7719: the place is the seller, Mesita does not resell). Mesita pays a place today for food and drinks it serves later, at two for one. Guests buy them in the app below menu price; the place is the seller of every one, and Mesita receives most of the price until what it paid for has been served. A place has a limit Mesita approves, that starts small, reopens as guests are served and grows only with the place's own sales. Inside it the money arrives one of two ways: Mesita sends an amount at once, or the place takes it in parts when it needs it. The ratio never moves, and Mesita chooses when they are offered, aiming at that place's empty hours. It needs capital: every forward sale is Mesita's own money, and Mesita has funded none yet. Planned as the main line of revenue; the page says a card is an idea, not a plan, and prints no split.

## How Mesita earns

Until Forward Sales are available: one fee, 5% of what the guest pays on a voucher, a bill paid by card or an accepted bid, never on the bonus and not charged yet; one payment to add a place; one payment for a year of Premier.

## Where it goes

Every restaurant could soon have an agent that accepts bids by rule, and guests agents that ask many places at once. They need somewhere to meet, with money that binds, and the bid already is that. It is a direction, not a product. The aim is 100,000 independent restaurants in the United States by 2030; the page prints no aim.

## Why it matters

A restaurant closes when it runs out of cash, and that can happen while its guests still like it: rent and wages come due in the weeks its tables are empty. The model is built to do three things about that. None is measured yet.

- **Restaurants that last.** Money that arrives before the meal pays the rent and the wages of a slow week. The restaurant owes meals for it, not money, so a slow month adds no interest and no fixed payment.
- **Less waste.** A kitchen open for an empty room has already paid for its staff, its energy and its fresh ingredients. A table sold in a quiet hour puts them to use.
- **Eating out for more people.** A meal bought ahead or by bid costs the guest less than the menu price, so a guest who would not pay the full price can still go.

## How Mesita behaves

Mesita stands between a restaurant and its guests. A company in that position can take more than it adds. Four rules keep Mesita from doing that, and each is how the product works today.

- **The money goes to the restaurant.** Every guest payment is charged on the restaurant's own Stripe account. The money lands with the restaurant, never with Mesita.
- **One fee, the same for everyone.** 5% of a sale, at every restaurant and on every kind of sale, and nothing on the bonus. It is not charged yet.
- **The restaurant decides.** The restaurant is the seller. It accepts each bid by hand or turns it down, and Mesita does not set its menu prices.
- **Credit never expires.** Mesita earns nothing from credit a guest forgets.

## How it could be wrong

- **The discount goes to regulars.** Vouchers can be spent at any hour. Bids are the defence: at least two places are asked, and the restaurant chooses.
- **Menus rise to cover the bonus.** If prepaid sales become most of a restaurant's sales, the menu turns into a peak price, like a hotel's listed rate.
- **Restaurants answer too slowly.** A bid lives minutes. Rules set in advance, and later agents, are the answer; neither is built.
- **A bonus won in a quiet hour is spent in a busy one.** The product does not prevent it today.
- **A place sells more than it can serve.** The limit on what each place may owe its guests is the guard.
- **A place closes.** In Forward Sales the money at risk is Mesita's. Limits that start low and grow only with use are the defence, and they are untested.
- **The fixed bonus is wrong.** Mesita sets the price instead of finding it.
- **Discovery does not work.** Everything above needs guests on Mesita first.

## Still open

- **When a bonus arrives and whether it can be spent at any hour.** Under discussion for bids and vouchers together.
- **Customer intelligence.** A restaurant that can see who is asking, a new guest or a regular, may answer them differently. Mesita does not design for this or score guests; it will watch it, and set limits if it turns unfair.
