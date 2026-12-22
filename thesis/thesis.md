# The Mesita thesis

A draft for investors, edited here before any of it goes on mesita.ai. Nothing in this file is live: the page at `/investors/thesis` shows an older text, and bids are not offered yet. How Mesita works today is in [`docs/`](../docs/README.md); the deck outline is [the pitch](pitch.md).

Mesita holds two theses. The first is what it launches with. The second needs the first to exist.

## Thesis one: what Mesita launches with

**For guests: discover more, pay less.**
**For restaurants: instant liquidity that comes with future customers.**

### The problem

A restaurant buys customers and cash in two separate, expensive purchases. Customers come from ads and delivery apps. Cash comes from loans. Neither purchase helps the other.

A guest has the opposite problem. There are hundreds of places to choose from, no good way to pick, and no reward for committing to one.

### What Mesita does

A guest finds a place on Mesita and prepays credit there. They get more to spend than they paid. The restaurant gets the money today, and a guest with a reason to walk in later.

One prepaid sale brings the restaurant both things it used to buy apart: the customer and the cash. The money arrives first and the customer second, which is why the line says instant liquidity and future customers.

### Why "liquidity" and not "profit"

After the bonus, a prepaid sale often carries little margin. What the restaurant gets is cash now, repaid later in food. Food costs it less than money does, so this is cheaper than a loan. It is also a marketing channel where the budget lands on the guest's plate instead of with an ad network.

### What is built

- **Discovery.** Guests browse and search places near them.
- **Prepaid credits.** Two vouchers per place: Small and Big. The charge is on the restaurant's own payment account. Mesita does not hold the money.
- **Reservations.** Memo, Mesita's agent, books the table.

## Thesis two: Mesita Bids

**Empty tables earn nothing. Mesita Bids finds the price that fills them.**

### The problem

A restaurant has high fixed costs, almost no cost for one more guest, and seats that expire every hour. Yet every hour carries one price. Dinner costs the same at 6 pm on a Tuesday as at 9 pm on a Saturday.

In an empty hour, any price above the cost of the food is a gain. Many guests would pay more than that and less than the menu price. Those sales do not happen. Economists call the loss deadweight loss: a sale that would suit both sides and that the menu price keeps apart.

Airlines, hotels and ride-hailing solved this with prices that follow demand. Restaurants cannot do it in the open. A guest paying full price beside one paying half is an angry guest. Their substitutes, happy hours and coupons, are fixed in advance and offered to everyone, so they mostly discount guests who would have come anyway.

### The mechanism

A guest prepays and sends the money to at least two restaurants as a bid. The bid carries a bonus that starts high and falls over an hour. The first restaurant to accept wins the guest and the money.

- **It is a Dutch auction.** The bonus falls until someone takes it. One click settles it, which is fast enough for tonight's dinner. An auction where offers rise would need rounds and attention nobody at a restaurant has.
- **Price follows demand.** An empty restaurant accepts early, at a high bonus. A half-full one waits. A full one never accepts. Nobody sets a price.
- **At least two places.** With one place, the guest was coming anyway and the discount is pure loss. With two, saying no means losing the sale to a neighbour.
- **It is prepaid.** The bid is money, not a request, so the competition is real. A guest cannot name a second place only as pressure, because that place may accept first.
- **It is private.** The discount is a bonus on prepaid credit, seen by one guest and one restaurant. The menu never changes.
- **Guests pull.** Restaurants stop pushing promotions at everyone. Guests ask, and the places that want the sale answer.

### What it rests on

Bids come second because three systems must run first:

- **Discovery** supplies the places that compete for a guest.
- **Prepaid credits** make a bid binding money.
- **Customer intelligence** tells a restaurant who is asking: a new guest or a regular.

### What we expect to happen

A restaurant that can see who is asking will treat guests differently. It will likely take a high bonus from a guest it has never served and let the bonus fall for a regular. Mesita does not design for this or score guests. It is what follows when a seller can see a buyer and choose. We will watch it, and set limits if it turns unfair.

## Where it goes

Every restaurant has a phone number and a website. Soon each will have an agent that accepts bids by rule. Guests will have agents that send one bid to a hundred places at once. Mesita becomes the layer between them.

That layer is worth most where supply is fragmented. Chains set prices centrally and may stay out. Independent restaurants set their own prices, feel empty tables most, and cannot build this alone. The aim is 100,000 independent restaurants in the United States by 2030.

## Why it matters

A restaurant closes when it runs out of cash, and that can happen while its guests still like it: rent and wages come due in the weeks its tables are empty. The model is built to do three things about that. None is measured yet.

- **Restaurants that last.** Money that arrives before the meal pays the rent and the wages of a slow week. The restaurant repays it by serving meals, so a slow month adds no interest and no fixed payment.
- **Less waste.** A kitchen open for an empty room has already paid for its staff, its energy and its fresh ingredients. A table sold in a quiet hour puts them to use.
- **Eating out for more people.** A meal bought ahead or by bid costs the guest less than the menu price, so a guest who would not pay the full price can still go.

## How Mesita behaves

Mesita stands between a restaurant and its guests. A company in that position can take more than it adds. Four rules keep Mesita from doing that, and each is how the product works today.

- **The money goes to the restaurant.** Every guest payment is charged on the restaurant's own Stripe account. The money lands with the restaurant, never with Mesita.
- **One fee, the same for everyone.** 5% of a sale, at every restaurant and on every kind of sale, and nothing on the bonus. It is not charged yet.
- **The restaurant decides.** The restaurant is the seller. It accepts each bid by hand or turns it down, and Mesita does not set its menu prices.
- **Credit never expires.** Mesita earns nothing from credit a guest forgets.

## How it could be wrong

- **Discounts reach guests who would have come anyway.** Then restaurants lose margin and leave. The two-place minimum and the falling bonus are the defences.
- **Menus rise to cover the bonus.** If bids become most of a restaurant's sales, the menu turns into a peak price, like a hotel's listed rate, and guests who do not bid pay more.
- **Restaurants answer too slowly.** A bid that waits an hour for a busy manager fails. Acceptance rules set in advance are needed.
- **A bonus won in a quiet hour is spent at a busy one.** That defeats the purpose.

## Still open

- **The bonus's range.** This draft says the bonus starts high and falls. The built rule is 50% falling to 20% over the hour; a wider range is under discussion.
- **When a bonus arrives and whether it expires.** Under discussion for bids and vouchers together.
- **The names.** The apps say Bid Credits. This draft says Mesita Bids.
