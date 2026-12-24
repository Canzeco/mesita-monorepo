# The Mesita thesis

**Mesita is the global discovery and prepayment platform for restaurants and cafés.**

For guests: **Discover more and pay less.** For places: **Get discovered and get prepaid.**

A draft for Pato to review (MESITA-7774). Nothing in it is published: `/investors` and `/investors/thesis` still print the earlier text, and they change on his word. How Mesita works today is in [`docs/`](../docs/README.md); the deck outline is [the pitch](pitch.md).

## The problem

A restaurant pays first and is paid after. Rent, staff, gas and electricity are owed whether the room is full or empty, and the food is bought before anyone orders it. The money comes in only when guests do. The rent and the payroll of a slow week still come due on their dates, so a restaurant can run out of cash while its guests still like it.

Most of those costs are fixed. Once the room is open and the staff is in, serving one more guest costs the ingredients on the plate and what is in the glass, and little else. A seat cannot be stored: a table that sat empty on Tuesday afternoon cannot be sold on Saturday night. So a place carries capacity it has already paid for and does not use.

That unused capacity is a loss for both sides. In the empty hour there are guests who would pay less than the menu price and more than what it costs to serve them. The place would have earned something and the guest would have eaten out. The sale does not happen, and nobody gains. Economists call this a deadweight loss: a trade both sides wanted that never took place.

The owner cannot fix either problem alone. A lower menu price reaches the guests who were happy to pay the full one, and a lower price soon becomes the price. Borrowed money comes with fixed payments, which are hardest to make in the slow month they were meant to cover. And neither one brings a customer.

## What prepayment does

A prepayment is a guest paying a place before the visit and receiving more to spend there than they paid. The place can afford that bonus because it pays it in food and drinks, which cost it less than their menu price. The menu does not change, and the bonus goes only to the guest who committed money ahead.

This gives a place two things. It gets cash before it serves anything, which is what pays the bills of a slow week. And some guests who would not have come at menu price now come. The first is certain. How much of the second happens is not known yet, and this thesis says so below.

## What Mesita is

Mesita has six solutions, three for each side. Guests get Global Discovery, Prepaid Discounts and Reservations Agent. Places get Place Discovery, Prepaid Sales and Mesita Capital. The first five are built. Mesita Capital is built and switched off.

The order matters. The discovery platform and the prepayment platform exist to support Mesita Capital. Money paid to a place ahead of its sales only works if there are guests to buy those sales and a payment system to record them. Mesita builds both first.

## How it works for guests

A guest opens Mesita to decide where to go. Places are on one map, on the phone and on the web, and Memo, Mesita's agent, phones the place and books the table. At a place that sells credit, the guest can then pay less by paying ahead, in two ways.

A voucher is a fixed purchase. Small costs MX$200 and adds 10% in credit; Big costs MX$2,000 and adds 20%.

A bid starts with the guest. The guest names the money, MX$200 or MX$2,000, and sends one bid to two or more places. The places compete: they have 10 minutes, and the first to accept receives the guest and the money. Nothing is charged until a place accepts. A bid carries a larger bonus than a voucher, 50% or 60%.

A bonus is not a discount of the same size. A guest who gets 50% more credit is paying 33% less, not 50% less; 20% more is about 17% less. Credit pays the bill at the place and never expires.

## How it works for places

A place is listed on Mesita and found by guests without doing anything. When it chooses to sell credit, each guest's payment is charged on the place's own Stripe account, before the guest visits. The money goes to the place. Mesita never holds it.

What a place gets from Prepaid Sales is liquidity, meaning cash ahead of the visit. It should be judged that way, and not by profit on each sale. A prepaid sale earns the place less than a sale at menu price. The bonus is the price it pays for money today, and it pays it in food and drinks.

The natural buyers of a voucher are the place's regulars. They trust the place and already know they will come back, so they are the first to pay ahead. Mesita does not try to keep them out: their money, paid weeks early, is the liquidity.

## The balance

Every bonus a place gives sits on a balance. On the green side are guests who would not have come. The bonus brings them, and the place still earns a little over what the visit costs to serve. On the red side are guests who were coming anyway. They take the bonus too, and there the place only gives up margin.

Mesita sells the whole balance, not the green side alone. Prepaid credit can be spent on a full night as easily as on an empty one. So Mesita does not claim that empty tables become liquidity and customers. That is an aim. It becomes true only if green weighs more than red, and that has to be measured before it is said: for each peso of credit spent, at what hour, and by a guest the place already had or not.

## Mesita Capital

Mesita Capital is the product the rest is built for. Its line is "Liquidity that comes with customers."

In Prepaid Sales the place is paid when a guest buys. In Mesita Capital it is paid before any guest buys. Mesita pays a place today for food and drinks it will serve later, at two for one: for each peso Mesita pays, the place owes two pesos of credit. The place then sells that credit to guests through Mesita, at the price of a Small or Big voucher and with a larger bonus. Most of what guests pay goes to Mesita, and the place keeps the rest.

As it is configured today, Mesita pays a place MX$10,000 for MX$20,000 of credit. The bonus is 33.33%, so guests pay MX$15,000 for that credit. Mesita receives 90% of it, MX$13,500, and the place keeps 10%, MX$1,500, on top of the MX$10,000 it was paid at the start. These are settings, not results.

It is a purchase of future sales. The place owes food and drinks, never money, so there is no interest and no fixed payment in a slow month. A travel wholesaler does the same when it buys blocks of hotel rooms ahead and resells them. Other ways for a place to get cash ahead bring no guests. Here each peso comes with a guest who then shows up.

It is liquidity for variable costs, not growth capital. At two for one, the money covers what it costs to serve the food and drinks owed: ingredients, and part of a slow week's wages. It does not pay for a second location.

Each place has a limit that Mesita approves, and that reopens as guests are served. The bottleneck is capital: every purchase is Mesita's own money, paid out before any guest buys.

## How Mesita earns

Today there is one fee: 5% of what a guest pays on a voucher, an accepted bid or a bill paid by card, and nothing on the bonus. It is not charged yet. There are two single payments: US$20 to add a place and US$200 for one year of Premier.

Later, Mesita Capital is planned as the main revenue: the difference between what Mesita pays a place and what it receives as the credit sells. In the example above that is MX$10,000 paid and MX$13,500 received, if all of the credit sells.

## Go-to-market

Places come first. A place that joins brings its own regulars, who already have a reason to prepay there. The hook is Rewards, a free visits card a place gives its guests. A place that is not ready to sell credit can still say yes to a free card, and each scan puts one of its guests on Mesita. Rewards is only the way in. It is not one of the six solutions, and Mesita does not present it as value.

## What is not built or not proven

Mesita Capital is behind a switch that is off. No place has been funded and no credit from it has been sold. The 5% fee is not collected. Nothing is measured: not how much credit is spent in quiet hours, and not how much is bought by guests a place did not have. And it is not known whether guests open Mesita on a night they are not looking to pay less.

## Risks

Mesita may not raise the capital. Mesita Capital grows only as fast as Mesita can fund it. Without it, Mesita remains a discovery and prepayment platform with a 5% fee.

Red may weigh more than green. Then a place trades margin for cash and gains no guests. Mesita's value to it is liquidity alone, and the place may decide the cost in margin is too high.

A place may close while it owes credit. In Mesita Capital the money lost is Mesita's. The limit on each place is the defence, and it is untested. A place may also sell more credit than it can serve; a second limit, on what it may owe its guests, guards against that.

Menu prices may rise to cover the bonus, if prepaid sales become a large part of what a place sells. That would take the saving back from the guest.

Discovery may not work. All of the above needs guests on Mesita first.
