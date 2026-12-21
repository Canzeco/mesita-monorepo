# Bids

**State: built, switched off.** Guests see only a promo: a Coming soon tile on Pay, a page that explains it, and a button that counts who wants it.

## What it is

**The guest names the money, and restaurants compete for it.** The guest offers an amount to several places at once. Each one sees the offer, with a bonus that falls every two minutes. The first place to accept gets the money, and the guest gets credit there worth more than they paid.

## How it works

### The guest

1. Picks an amount: **MX$200, 500 or 1,000**. At places in dollars, US$20, 50, 100, 200 or 500.
2. Picks **2 to 20 places**, and a saved card. The bank checks the card for zero; nothing is charged.
3. Sends. The bid lives **one hour**.
4. The bonus starts at **50%** and falls 1 point every 2 minutes, to **20%** when the hour ends.
5. When a place accepts, the card is charged. **The money is credit at once, and the bonus arrives 1 hour later.**

If nobody accepts, the bid expires and nothing is charged. While it waits, the guest can cancel it or change the card. A guest has one live bid at a time.

### The place

- The team gets a push when the bid arrives, halfway, and with 5 minutes left.
- It sees what the guest pays, the bonus now, what it would owe in food, and how many places compete.
- The owner or an editor accepts. The first to accept wins, and it cannot be undone.
- The others read "Taken by another place".

### The money

The card is charged on the winning place's own Stripe account. Mesita keeps 10%, the place 90%, and Mesita pays the card fee.

**Example.** A guest offers MX$1,000, and a place accepts at 41%. The guest pays MX$1,000 and has MX$1,410 to spend there: MX$1,000 now and MX$410 in an hour. The place receives MX$900 and Mesita MX$100.

## What exists today

Both sides, from the guest's first tap to the place's ticket. The promo is gone (MESITA-7599).

- **The server's switch** is the flag `bids`. While it is off, every bid function answers 404, except the guest's Cancel.
- **The app has no switch of its own** (MESITA-7599): Pay's Bid Credits tile shows only while the server's flag is on. The Coming soon tile and the page `/pay/bid-soon` are gone.
- **Who wants it:** the guests who pressed "Tell me when it's ready" while it stood are in the table `bid_interest`. No screen shows the count; the query is in the page linked below.
- **The rules** are in the table `bid_config`, so a migration can change a number without new code.

[Why bids are off, and how to open them](../bids/launching-bids.md) is the page to read first. It links every part.

## Why it waits

A bid is a race. It needs several places near the guest that watch their phones and answer within the hour. At launch there are few, so most bids would end with no answer, and that guest would not try again. Vouchers already bring a place prepaid money, and nobody has to accept anything.

## When to bring it back

**In one city first, once about 20 places there sell vouchers and answer a push quickly.** The 20 is a judgement, not a measurement.

## What is missing

1. **Pushes that reach a team.** The place learns of a bid by push only. On 2026-12-17 no phone had a registered push token. The team's push goes to the Mesita Business phone app, which is itself on hold ([Business phone app](business-phone-app.md)). Without it, a place must have its Bids page open on the website. Opening bids means solving this first.
2. **A way to open one city.** The flag is for everyone. Opening one city means building that, or turning bids off at each place elsewhere.
3. **The message to those who asked.** Nothing is sent by itself to the guests in `bid_interest`; `admin-bid-interest-notify` is built to tell them once, and is run by hand ([Telling them](../bids/launching-bids.md#telling-them)).
4. **Mesita's 10%.** The switch for every fee, `money_config.collect_fee`, is off until a live test passes.

## Steps to bring it back

The full list is in [What opening bids takes](../bids/launching-bids.md#what-opening-bids-takes). In short:

1. Solve how a team hears of a bid within a minute.
2. Choose the city and check each of its places: Commerce on, Stripe charging, card payments on, Bids on.
3. Decide whether the fee is taken from the first bid.
4. A migration turns the flag on. It is real money, so it waits for Pato.
5. A new build of the app, which no longer carries the Coming soon page (MESITA-7599).
6. Tell the guests who asked, and change the website's Coming soon.
7. Delete the `bid_interest` functions and table, and this file.

To close them again, turn the flag off. A live bid can always be taken back.

## Open questions

- How does a team answer fast with no Business app: a text message, a call from Mesita, or the app back?
- Are bids for every guest, or a perk of [Mesita One](mesita-one.md)? The built system is for every guest.
- Do 2 places make a good race, or should the smallest number be higher?
- Is 50% to 20% the right range? No real bid has been sent yet.

## Where the detail lives

[Bids](../bids/README.md) · [How a bid works](../bids/overview.md) · [Mesita's 10% fee](../bids/mesitas-fee.md) · [Diagrams › Bid](../diagrams/bid.md).
