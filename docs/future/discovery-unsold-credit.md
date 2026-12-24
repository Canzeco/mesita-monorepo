# Discovery favours unsold credit

**State: designed, not built, and it ships at 0.** A sixth factor in the Discovery score that lifts a place while Mesita still has unsold credit there. No code exists. Everything under "The design" is a **Suggestion** of the writer (MESITA-7655) except what is marked as Pato's.

## Why

Pato, 2026-12-22. With [Mesita Capital](../vouchers/special.md) Mesita pays a place first, and the money comes back only as guests buy that place's Special vouchers. The only visibility a place can buy is [Premier](../premier/README.md), and a place Mesita has paid may not have bought it. So the credit Mesita paid for can sit unseen. His direction: give a place an advantage in Discovery while it holds credit Mesita paid for and has not sold.

It also fits [the balance](empty-tables.md#the-balance): a guest who finds a place in Discovery is more often one who was not coming anyway.

## What exists today

Special vouchers are **built and switched off**. They are not missing, as the issue first said.

- **The stock number is stored.** Each Mesita Capital purchase is a row of `special_advances` with its face (`face_cents`), the credit sold (`sold_cents`) and a state: `selling`, `sold_out`, `paused` or `closed` (migration `20270211180200_special_advances.sql`). A sale adds to the sold credit and a give-back takes from it, so the number is always current.
- **The switch.** Listing and selling need the flag `special_vouchers` (`_shared/core/flags.ts`) and `money_config.collect_special_share`, read together by `specialGate` in `_shared/wallet/special.ts`. Both are off, and both move only by a migration. Turning them on is Pato's, after Stripe, the tax advisor and the lawyer.
- **No advance exists**, so there is no stock to read in production.
- **The score has a factor of the same shape.** Commerce is 1 + Commerce Factor × commerce points ([The score](../discovery/the-score.md#commerce)), counted in SQL by `place_commerce_points` and in TypeScript by `commercePoints`.
- **The feed table** gives every list its own row of numbers, edited on Admin › Discovery ([The feed table](../discovery/lanes-and-feeds.md)).

## The design

### The signal

**Unsold share = the credit still to sell ÷ the face**, over the place's advances in the state `selling`, in live mode. It runs from 1 (nothing sold yet) to 0.

- It falls with every sale, so the lift fades as Mesita's money comes back. A give-back raises it again.
- An advance that is `sold_out`, `paused` or `closed` counts for nothing. A place with no advance reads 0.
- It reads 0 for every place while the Special switch is off, and for a place that cannot sell right now (the same facts that decide whether a voucher counts as a commerce point).
- A purchase waiting for its payment already holds its credit as sold, so the lift never counts credit a guest is in the middle of buying.

It is a share, not pesos, so a small purchase and a large one lift alike and the factor has a fixed top.

### The factor

**Capital = 1 + Capital Factor × unsold share**, and 1 whenever the factor is 0.

**Score = Proximity × Timing × Google × Foursquare × Commerce × Capital**

It multiplies, like every other part. It never adds, never reorders after the score, and never touches a gate.

### The knob

One new column on the feed table, **Capital Factor** (`capital`), the same on every row. **Its default is 0 on all five feeds**, so it ships dark: the SQL ranks skip the read, as they skip the commerce count at 0. The operator raises it one feed at a time: Proximity, Map and City are the lists it is meant for (Home and the Search map).

### Beside Premier

An owner paid for Premier; this lift is free to the place. So it must stay smaller.

- A Premier slot picks by score × Premier Factor. **The lift at full stock, 1 + Capital Factor, is held under the feed's Premier Factor**: the server clamps it when it reads the row. In a slot, a Premier place then always beats a place with stock at the same distance and quality.
- A regular spot never counts Premier today, so there the lift works like any other part of the score.
- A Premier place with stock gets both: Capital in its score, Premier in the slot.
- On a feed with no slots (Premier Factor 1, as on Credits and Pay) there is nothing to protect and no clamp.

Not chosen: a separate "Special" row or filter. It needs a new screen for guests, and the aim is that the places are seen where guests already look.

### No floors to pass

The issue asks that a lifted place does not pass the quality floors. Discovery has no minimum of stars or reviews (MESITA-7415). What holds instead:

- **Gates and always-on rules come first.** A closed place, one that is not ready or one with no family is never a candidate, whatever its stock.
- **Zero stays zero.** A place with no Google numbers scores 0, and 0 × any lift is 0.

### What the guest is told

No mark on the card. The place did not pay for the lift, the place's own Buy button will show the Special voucher once the guest's screens are built, and the Premier seal keeps one meaning: a paid slot.

Mesita does gain from the ranking, though. **Open question**, for Pato and the lawyer who clears Special: whether the terms, or a line where Mesita explains its ranking, must say that Mesita may rank higher a place whose credit it paid for.

### Not the seven commerce points

On the same call Pato asked whether Commerce should be split, or should count seven points (Pay Bill, and Small and Big for each of Standard, Special and Bid). That is a different change with a different job: commerce points say what a place sells, and they move only Credits and Pay, where the Commerce Factor is above 0. Raising Commerce on Home to push Special would lift every place with a Commerce account alike. The two can live together. The seven points are not designed here.

## What is missing

- **The read.** A SQL function for the unsold share, service role only, used by `catalog_rank_lanes` and `map_rank_lanes`, with a TypeScript twin for `recipeScore` and the two money lists, and a test that pins both to the same arithmetic.
- **The column.** `capital` in `params.feeds`: its default, its bounds and the clamp under Premier (`discovery-feed-params.ts`), the admin twin, and the contract tests that keep them equal.
- **Admin › Discovery.** The twelfth column and a FAQ.
- **The Scores card** in Mesita Business › Admin: one more row.
- **The score on the wire.** A card's breakdown (`area`) carries each part. The Capital part would tell anyone reading it how much of a place's advance is unsold. It stays off the wire, or goes only to staff.
- **The guest's screens.** Home, Search and map cards, and the place screen's Buy button, do not carry Special yet ([Special vouchers: what is not built](special-vouchers.md#the-screens)). A lift that sends a guest to a place where nothing shows the voucher brings no sale.

## Open questions

- The range of Capital Factor. The clamp under Premier is its real top; the box needs a number.
- Share or pesos. A share treats every advance alike. Mesita's exposure is in pesos, so a large unsold advance may deserve more lift than a small one.
- Whether Memo's searches should read it. They rank with the same feed rows, so they would by default.
- Whether an advance that sells too slowly should also show in Admin before anyone raises the factor. Nothing measures the pace of sales today.

## Why it waits

- **Special is off**, and no advance exists. There is no stock to favour.
- **The first launch adds no new bias to the score** (Pato, 2026-12-04, on a bias by family).
- **The guest's screens for Special** come first.
- **Nothing is measured.** The factor should be raised only when advances are seen to sell slowly.

## How to bring it

1. Special is switched on, a pilot place holds an advance, and guests can see and buy the voucher.
2. Pato answers the open questions, the guest's one first.
3. One pull request adds the read, the column at 0, the admin column and the tests. Nothing moves in any list.
4. The operator raises Capital Factor on one feed and checks a ranked list.
5. The same pull request moves these facts to [The score](../discovery/the-score.md) and [The feed table](../discovery/lanes-and-feeds.md), and deletes this file and its row in [Future](README.md).
