# Mesita Thesis 3.1

**Mesita is the global discovery and presales marketplace app for visiting restaurants and cafés.**

For guests: **Discover more and pay less.** For places: **Get discovered, get prepaid, and get capital.**

The thesis is written in three rings, from the inside out: why Mesita should exist, how it works, and what it is. It ends on what would prove it wrong. mesita.ai prints it at `/investors/thesis`. How Mesita works today is in [`docs/`](../docs/README.md); the deck outline is [the pitch](pitch.md).

## Why (core)

**Restaurants are one of the largest industries in the world, and one of the most fragile.** People spend about US$3.2 trillion a year eating and drinking out. Almost all of it belongs to small independent owners, and a typical one keeps about five cents of every dollar it sells.

**With margins that thin, the empty table is where the money is.** Rent and wages are paid whether the room is full or empty. One more guest costs only the ingredients plus gas and electricity, about a third of the menu price. And a table cannot be stored. The one that sat empty tonight is gone.

**A table stays empty for one of two reasons.** The people who would fill it do not know the place, or they know it and will not pay the menu price. Nothing a restaurant has today solves either one. To be found, it depends on apps built for everything. To offer a lower price, it can only cut the menu for everybody.

**Mesita exists to turn empty tables into cash and customers for the restaurant.**

## How (middle)

**Two causes, two answers, one app.** Discovery for the people who do not know the place. Presales for the people who will not pay the menu price.

**Discovery starts with each place's regulars.** A place joins for free: its profile is already written, and it gets a free loyalty card to hand to its own guests. Those guests enter the app. One place's regulars are every other place's new guests. AI agents write and maintain the profiles, so listing a new city needs no team. Winning it takes places and their regulars, not ads.

**Guests stay because the place they choose can cost less.** A map shows where to go. Only Mesita also sells the visit.

**A presale is a lower price only for the guest who pays ahead.** The guest pays today and receives more credit than they paid. The bonus is paid in food and drinks, so it costs the place less than it is worth to the guest. The money arrives before the guest does. The menu does not change.

**The bonus is small where the buyer is probably a regular, and large only where the buyer is probably new.** A voucher is bought by someone who has already chosen the place, often a regular. It adds 10% or 20%, and what the place buys with it is cash ahead. A bid comes from a guest who has not chosen. It goes to several places, adds 30% or 40%, and a place accepts it only when it wants that guest.

**The danger is cannibalizing, and it has a number.** A guest who was coming anyway and pays less takes profit the place already had. A voucher still pays for itself when about one buyer in four is new. A bid needs nearly one in two.

**The place holds the controls, and the guest's credit has no strings.** Credit never expires and works at any hour. The place protects itself another way: it switches vouchers off, lets a bid pass, and raises its menu price if it fills up. The menu price stays the top price, as a hotel's listed rate does.

**Then Mesita pays first.** Mesita Capital buys a place's food and drinks wholesale, two for one, pays today, and resells them to guests in its app. It is the largest offer and the least forgiving: it pays for the place only when about three buyers in four are new. So it opens last, place by place, where presales have already shown who buys.

**This is a new kind of marketplace.** The last generation matched buyers and sellers and took a fee. This one buys a fragmented industry's unused capacity wholesale, pays ahead, and resells it at retail in its own consumer app.

## What (outer)

**Mesita is an app where a guest decides where to go out: restaurants, cafés and bars.** The guest can also pay for the visit ahead of time, for less than the menu price.

**For guests.** *Discover more:* thousands of places on one map, each with a full profile. *Pay less:* a voucher prepays one place, with a bonus of 10% or 20%. A bid offers the same prepayment to several places at once, with a bonus of 30% or 40%, and the first place to accept takes it.

**For places.** *Get discovered:* the place is on the map before it signs up, and the owner claims its profile for free. *Get prepaid:* the place is the seller, and the money reaches its own account before the visit. *Get capital:* Mesita Capital is liquidity that comes with customers.

**And more:** reservations, loyalty cards, bills, gifts, a social feed, and so on. The thesis does not rest on them.

**Not delivery or takeaway.** That market is crowded, and an order that goes out the door does not fill a table.

## What would prove it wrong

- **Buyers are mostly guests who were coming anyway:** fewer than one in four new on vouchers, or one in two on bids.
- **Credit is spent mostly in hours when the place is already full.**
- **Credit bought by Mesita Capital sells more slowly than Mesita pays for it.**
- **The law reads the purchase as a loan.**

None of these is measured yet. Mesita Capital is built and switched off.

## Where the figures come from

The spending is Euromonitor's consumer foodservice market for 2024, published 1 July 2025. The five cents are the United States National Restaurant Association's pre-tax profit of a typical restaurant in 2019, and the third of the menu price is the share of sales a typical restaurant there spent on food and drinks before the pandemic.

The shares of new buyers are arithmetic, not data. They assume that serving one more guest costs 35% of the menu price (the third, plus gas and electricity), that Mesita charges no fee, and the big sizes: a voucher at +20%, a bid at +40%, and Mesita Capital at two for one. A buyer who was coming anyway costs the place the whole discount; a new one earns it the price paid less the cost of serving. The share is where the two cancel: 26% on a voucher, 44% on a bid, 77% on Mesita Capital.

## Versions

Each version is one merged change to this file; earlier texts are in its git history.

| Version | Date | What changed |
|---|---|---|
| 3.1 | 2026-12-25 | The bonus follows who buys: a voucher is cash ahead from a regular, a bid wins a new guest. Cannibalizing gets break-even shares. Discovery starts with each place's regulars. A last section says what would prove it wrong. The jobs figure leaves. |
| 3.0 | 2026-12-24 | Rewritten in three rings: Why, How, What. The line names discovery first. Two causes of an empty table. Funding, the path and the wider view leave the text. |
| 2.0 | 2026-12-24 | The argument is written out, from the lost value to what would prove it wrong. The place line gains "and get capital". Pay first is added as a view. |
| 1.2 | 2026-12-24 | A bid adds 30% or 40%, no longer 50% or 60%. |
| 1.1 | 2026-12-24 | Amounts are in dollars, not pesos. |
| 1.0 | 2026-12-24 | The first numbered version: the line, the structure, four stages. |
