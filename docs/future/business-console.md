# Mesita Business, the new structure

**State: designed, not built.** What Mesita Business is today is in [Business app](../business-app/README.md). This file is where it is going (Pato, 2026-12-26, MESITA-8033), so that one place set up once serves both guest apps, Mesita and [Mesita Mini](mesita-mini.md).

Where this plan and the backend refactor disagree, this plan wins (Pato, the same day): it is the product a person sees.

## The menu

Five rows, in this order: **Activity · Profile · Prepaid · Business · Card.**

The menu reads these names today (Pato, 2026-12-27, MESITA-8091: Mesita sells only prepayments, so what was Offers is Prepaid; "there will be no stamps", so Loyalty is a page apart that stays hidden behind the Rewards capability); Card is on the menu and its page is built later.

## Activity

What happened at the place. Records, nothing to set. Nine pages, in this order:

1. **Customers.** Who the place's guests are.
2. **Notifications.** What was sent to them: each one, how many it reached.
3. **Views.** Who saw the place, and from where: Mesita Mini or Mesita's discovery, with likes and profile opens.
4. **Reservations.**
5. **Prepayments.** Every voucher sold. A voucher has one of three kinds: standard (the place sold it), Mesita (Mesita bought it ahead and resold it) and bid. Bids live inside this page.
6. **Injections.** What Mesita paid the place ahead, through Mesita Capital.
7. **Bills.** One row a visit, holding everything that happened on it: the bill and how it was paid (credits, card, or outside the app), the stamps it gave, its story, and a reward given.
8. **Gifts.** Credits that moved from one guest to a friend.
9. **Payouts.** Money sent to the place, to its bank or to its card.

There is no Payments page: money in is on Prepayments and Bills, money out on Payouts.

## Profile

What a guest sees of the place, the same in Mesita and in Mesita Mini: today's Basics, Photos, Location, Hours, Links and Reviews, with Preview.

**Suggestion:** Reservations (the table requests switch and the booking phone) moves to Business, since it is a setting and not something a guest sees.

## Prepaid

What the place sells ahead, and the bonus. On the web, two pages: **Vouchers**, the voucher switches, and **Google**, the Offer the place posts on its Google profile ([Prepaid › Google](../business-app/google.md)).

## Loyalty

Not on the menu. Built, and hidden while the Rewards capability is off: the place's Loyalty Card, the one card a guest holds there, with the stamps and the rewards.

- **Preview.** The card as the guest sees it.
- **Design.** Not built: the card has nothing to design yet.
- **Stamps.** How many fill the card, and the reward.
- **Notifications.** Where the place writes and sends them. Activity only lists what was sent.
- **QR.** The sheet the place prints.

## Business

What the place sets once.

- **Merchant account.** The Merchant account, renamed (MESITA-8035). What the owner signs is the Merchant agreement.
- **Stripe account.**
- **Prepaid capacity.** How much prepaid credit guests may hold at the place. Today's balance limit.
- **Growth capacity.** How much Mesita may pay the place ahead, through Mesita Capital.

The two capacities are two numbers, each apart from the other. Growth capacity is the limit of Mesita Capital, which is one line at one price (Pato, 2026-12-27, MESITA-8084), and it is zero for every place until Mesita Capital opens. Mesita buys at 2x1: it pays half the menu price, and resells what it bought as the same vouchers the place sells, at the same bonus (MESITA-8085). No voucher is called Special. Mesita Capital is optional: a place that does not want those terms does not take it, and keeps everything else. The line is written out in [Special vouchers](special-vouchers.md#one-line-at-2x1).

Only Growth capacity is Mesita's money. Prepaid capacity caps what the place owes its own guests.

It starts by hand and stays by hand: the place asks, Mesita pays. The advance is taken by the place's Stripe account, never by a card. There is no switch to pause selling and no selling hours: the capacities are the only limits.

Premier and today's Settings (the team, and Transfer and Remove) are here too since MESITA-8037, so the menu is five rows.

## The prices

Set by Pato on 2026-12-26 (MESITA-8044). The first row is live since MESITA-8046 and moved in MESITA-8092: the three vouchers a place sells give 5%, 10% and 20% today ([Vouchers](../vouchers/README.md)). The second row is the plan.

| | Guest's bonus, Small | Guest's bonus, Big | Mesita buys at |
|---|---|---|---|
| Voucher the place sold | 5% | 20% | Nothing: the place sells it |
| The same voucher, from Mesita Capital | The same | The same | 50% off (2x1) |

One list, two sellers. A guest sees one voucher list at a place. While Mesita holds unsold credit there, the purchase comes out of Mesita's stock and Mesita is the seller; when it runs out, the place sells its own again. The place repays Mesita in food only, never in money.

Mesita's 5% fee on each sale does not change. The bonus is small on purpose: the place brings its own guests to Mesita Mini, so a small bonus that brings them back is easy for it to accept. If few guests prepay before they arrive, 10% and 20% is the next thing to try.

## Card

Mesita Business cards: physical cards for the place's own money. They are not the Loyalty Card, the digital card a guest holds, and the page's header says so. The place's cards: one or more per place, since a place can have several owners. A card receives payouts, and what is spent with it is the card's own activity. A place may send its advances to one card and its prepayments to another; one card is the default.

It is not built, and it needs a company that issues cards. Pato named Pomelo as the one to talk to.

## Rules that change with it

- **One QR.** A guest shows one QR, never two. A paid bill gives the visit's stamp by itself, whether it was paid with credits or outside the app with the waiter's I received. Built (MESITA-8039): [Rewards](../rewards/README.md) says how.
- **A story counts double.** After a visit the guest has a set time to post an Instagram Story that tags the place and Mesita. A visit with a story gives two stamps. There is one card and one kind of stamp. A story with no visit gives nothing. [The Story stamp](../rewards/story-stamp.md) says what is built.
- **The bonus.** A small bonus on every prepayment, to bring the guest back; the bigger voucher gives double. The numbers are in The prices, above.
- **Gifts open the app they came from.** A gift sent from Mesita Mini opens in Mesita Mini, one sent from Mesita opens in Mesita.

## Open questions

- **How many stamps fill a card.** 5 and 7 were both said; 7 came last, with the story counting double.
- **How long the guest has to post the story,** and how Mesita reads it from a private Instagram account.
- **Who issues the cards,** and whether a card can be funded from the place's Stripe balance the same day.
- **How big the first Mesita Capital purchase at a place is,** now that no smaller line comes before it.

## The order it is built in

Each step is one change that can be undone.

1. The menu's names and order, and Activity's order: done (MESITA-8034, MESITA-8087, MESITA-8091). No address changes.
2. Merchant account becomes Merchant account: done (MESITA-8035), in every app, the server's messages and the Docs. The signed terms text and the stored names keep their words.
3. Bills: one page for the bill, the stamps and the reward: done, one row a visit (MESITA-8036, MESITA-8065). Bids are inside Prepayments.
4. Premier and Settings move inside Business: done (MESITA-8037), as one row and one bar, their addresses unchanged. Reservations' settings stay on Profile for now.
5. Loyalty's pages, Preview · Stamps · QR, and Prepaid, the voucher switches, a row of its own: done (MESITA-8038, MESITA-8091), no address changed. Design waits until the card has a look to choose.
6. One QR: a paid bill gives the stamp: done (MESITA-8039).
7. The story that counts double: the rule is in the database (MESITA-8040), called by nothing; checking a Story on Instagram is still to build.
8. Notifications: built and off behind the flag `place_notices` (MESITA-8041, MESITA-8067, [A place's notification](../notifications/place-notices.md)): Loyalty › Notifications writes, sends and lists. Activity has no page of its own for them yet.
9. Mesita Capital's capacity. Waits on Mesita Capital. The word is in since MESITA-8056: the built limit reads Growth capacity.
10. Card. Waits on an issuer.
