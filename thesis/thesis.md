# The Mesita thesis

**Mesita is the global discovery and prepayment platform for restaurants and cafés.**

The thesis: **Capital that comes with customers.**

For guests: **Discover more and pay less.** For places: **Get discovered and get prepaid.**

A draft for Pato to review (MESITA-7774). Nothing in it is published: `/investors` and `/investors/thesis` still print the earlier text, and they change on his word. How Mesita works today is in [`docs/`](../docs/README.md); the deck outline is [the pitch](pitch.md).

## The problem

A restaurant pays first and is paid after. Rent, staff, gas and electricity are owed whether the room is full or empty, and the food is bought before anyone orders it. The money comes in only when guests do.

Most of those costs are fixed. Once the room is open and the staff is in, serving one more guest costs the ingredients and little else. A seat cannot be stored: a table that sat empty on Tuesday afternoon cannot be sold on Saturday night.

A place carries capacity it has paid for and does not use, and that is a loss for both sides. In the empty hour there are guests who would pay less than the menu price and more than what it costs to serve them. The sale does not happen, and nobody gains. This is a deadweight loss: a trade both sides wanted that never took place.

The owner cannot fix either problem alone. A lower menu price reaches the guests who were happy to pay the full one, and a lower price soon becomes the price. Borrowed money comes with fixed payments, which are hardest to make in the slow month they were meant to cover. And it brings no customer.

## What prepayment does

A prepayment is a guest paying a place before the visit and receiving more to spend there than they paid. The place can afford that bonus because it pays it in food and drinks, which cost it less than their menu price. The menu does not change, and the bonus goes only to the guest who paid ahead.

This can give a place two things. Each time a guest buys, the place gets cash before it serves anything, which is what pays the bills of a slow week. And the bonus may bring guests who would not have come at menu price. How much of either happens is not measured yet.

## What Mesita is

Mesita has six solutions, three for each side. Guests get Global Discovery, Prepaid Discounts and Reservations Agent. Places get Place Discovery, Prepaid Sales and Mesita Capital. The first five are built. One part of them is switched off: Memo, the chat that answers a guest's questions in the app. Mesita Capital is built and switched off.

The discovery platform and the prepayment platform exist to support Mesita Capital. Money paid to a place ahead of its sales only works if there are guests to buy those sales and a payment system to record them. Mesita builds both first.

## How it works for guests

A guest opens Mesita to decide where to go. Places are on one map, on the phone and on the web, and Mesita's voice agent phones the place and books the table. At a place that sells credit, the guest can then pay less by paying ahead, in two ways.

A voucher is a fixed purchase. Small costs MX$200 and adds 10% in credit; Big costs MX$2,000 and adds 20%.

A bid starts with the guest. The guest names the money, MX$200 or MX$2,000, and sends one bid to two or more places. The places compete: they have 10 minutes, and the first to accept receives the guest and the money. Nothing is charged until a place accepts. Its bonus is larger than a voucher's, 50% or 60%.

A bonus is not a discount of the same size. A guest who gets 50% more credit is paying 33% less, not 50% less; 20% more is about 17% less. Credit pays the bill at the place and never expires.

## How it works for places

A place is listed on Mesita without doing anything, so guests can find it there. When it chooses to sell credit, each guest's payment is charged on the place's own Stripe account, before the guest visits. The money goes to the place. Mesita never holds it.

What a place gets from Prepaid Sales is liquidity, meaning cash ahead of the visit. It should be judged that way, not by profit on each sale. A prepaid sale earns the place less than a sale at menu price. The bonus is the price it pays for money today, and it pays it in food and drinks.

The natural buyers of a voucher are the place's regulars. They already know they will come back, so they are the first to pay ahead. Mesita does not try to keep them out: their money, paid ahead, is the liquidity.

## The balance

Every bonus a place gives sits on a balance. On the green side are guests who would not have come. The bonus brings them, and the place still earns a little over what the visit costs to serve. On the red side are guests who were coming anyway. They take the bonus too, and there the place only gives up margin.

Mesita sells the whole balance, not the green side alone. Prepaid credit can be spent on a full night as easily as on an empty one. So Mesita does not claim that empty tables become liquidity and customers. That is an aim. It becomes true only if green weighs more than red, and that has to be measured before it is said: for each peso of credit spent, at what hour, and by a guest the place already had or not.

## Mesita Capital

Mesita Capital is the product the rest is built for, and the thesis line names it: capital that comes with customers.

In Prepaid Sales the place is paid when a guest buys. In Mesita Capital it is paid before any guest buys. Mesita pays a place today for food and drinks it will serve later, at two for one: for each peso Mesita pays, the place owes two pesos of credit. The place then sells that credit to guests through Mesita, at the price of a Small or Big voucher and with a larger bonus. Most of what guests pay is meant to go to Mesita, and the place keeps the rest.

As it is configured today, Mesita pays a place MX$10,000 for MX$20,000 of credit. The bonus is 33.33%, so guests pay about MX$15,000 for that credit. Mesita's share is 90% of it, MX$13,500, and the place keeps 10%, MX$1,500, on top of the MX$10,000 it was paid at the start. These are settings, not results.

It is a purchase of future sales. The place owes food and drinks, never money, so there is no interest and no fixed payment in a slow month. The closest comparison is a travel wholesaler that buys blocks of hotel rooms ahead. The difference is that here the place stays the seller, and Mesita takes its share of each sale. A loan or a cash advance against card sales brings a place money and no guests. Mesita Capital is meant to bring both: the credit Mesita paid for is sold to guests, who then come to spend it. It has not done so yet, and whether those guests are new is the balance above.

It is liquidity for variable costs, not growth capital. At two for one, the money is meant to cover what it costs to serve the food and drinks owed. Whether it does depends on each place's costs, which Mesita has not measured. It does not pay for a second location.

Each place has a limit that Mesita approves, and that reopens as guests are served. The bottleneck is capital: every purchase is Mesita's own money, paid out before any guest buys.

## How Mesita earns

Mesita earns nothing from sales today. The model has one fee: 5% of what a guest pays on a voucher, an accepted bid or a bill paid by card, and nothing on the bonus. It is built and not charged. The fee would ride on the guest's charge, and Stripe refused that from Mesita's United States account on a place's Mexican account. There are two single payments: US$20 to add a place and US$200 for one year of Premier.

Later, Mesita Capital is planned as the main revenue: the difference between what Mesita pays a place and what it receives as the credit sells. In the example above that is MX$10,000 paid and MX$13,500 received, if all of the credit sells. Mesita's share of each sale is collected the same way as the 5% fee, so it meets the same refusal from Stripe. Collecting it outside the guest's charge is an idea, not designed.

## How it is funded

Mesita is raising capital: a pre-seed. That money pays for the company, the product and the go-to-market. It is not what Mesita Capital pays places.

What Mesita Capital pays places would come from debt that Mesita raises, once the pre-seed is in and enough places sell with Mesita. The plan Mesita prefers is to issue bonds through an investment bank that underwrites them and sells them on, because that can grow further than a loan from one bank. This is a plan. Nothing is raised, and how much it needs is not known. The debt would be Mesita's: Mesita buys future sales from a place and never lends to it.

## Go-to-market

Places come first. A place that joins brings its own regulars, who already have a reason to prepay there. The hook is meant to be Rewards, a free visits card a place gives its guests. A place that is not ready to sell credit can still say yes to a free card, and each scan would put one of its guests on Mesita. Rewards was switched on in December 2026 and is still being finished. Rewards is only the way in, not one of the six solutions.

## What is not built or not proven

Mesita Capital is behind a switch that is off. No place has been funded and no credit from it has been sold. The 5% fee and Mesita's share of a Mesita Capital sale are not collected: both are built on the charge Stripe refused. No capital is raised. Memo is switched off. Rewards is new, and whether it brings places and their guests is not known. Nothing is measured: not how much credit is spent in quiet hours, and not how much is bought by guests a place did not have. And it is not known whether guests open Mesita on a night they are not looking to pay less.

## Risks

Mesita may not raise the capital. Mesita Capital grows only as fast as Mesita can fund it. Without it, Mesita remains a discovery and prepayment platform, with a 5% fee it does not collect yet.

Red may weigh more than green. Then a place trades margin for cash and gains no guests. The place may find the cost too high.

A place may close while it owes credit. In Prepaid Sales the loss is the guest's: the place sold the credit and owes it, and Mesita does not. In Mesita Capital the money lost is also Mesita's. The limit on each place is the defence, and it is untested. A place may also sell more credit than it can serve; a second limit, on what it may owe its guests, guards against that.

Menu prices may rise to cover the bonus, if prepaid sales become a large part of what a place sells.

Discovery may not work. All of the above needs guests on Mesita first.
