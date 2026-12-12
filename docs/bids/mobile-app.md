# Bid Credits on the phone

The guest's side of Bids lives in the phone app (`apps/mobile`): a blue tile on the Pay tab, a screen to send a bid, a sheet to pick places, the live bid with its falling bonus, and the bid's ticket. Every number on these screens is the server's; the phone only formats and ticks it. With the `bids` flag off, `consumer-bids-list` answers 404 `not_available` and the phone shows no Bid Credits tile, no Bids tab and no live bid. The place screen draws its Bid Credits button only where the place read's `bids` is true ([How a bid works](overview.md)).

Bid Credits is **blue** everywhere (`colors.bid`, white words; its soft ground `colors.bidSoft`). Yellow belongs to Premier.

## One read

`consumer-bids-list` answers everything the screens need: the rules (amounts, start, floor, fall per minute, minutes at the floor, the least and most places, the wait before the bonus), the places that take a bid now, the names of the places on the guest's bids, and the guest's bids. The phone sends its point rounded to 3 decimals; the server uses it for distance and drops it.

`readBids` in `apps/mobile/src/features/pay/bids.ts` reads it under the query key `["bids", …]`. While a bid is live and the screen is in front it reads again every 5 seconds (`LIVE_READ_MS` in `bid-screen.tsx`), so a place that accepts shows within 5 seconds. Between two reads the bonus ticks every second from the server's read (`bonusBpsAt`: the bonus it read less what fell since, stopped at the floor). It counts from the read, never from the phone's own clock against the bid's end, so a hold at the floor (`hold_min`, 0 today) would still read right. Accept fixes the real bonus on the server.

## The screens

1. **Pay's tile.** With the flag on, Pay shows three tiles: Buy Credits (green), Pay Bill (black) and **Bid Credits** (blue, a white circle with the bid mark); three in a row are a little taller than wide. A live bid also sits in **Pending Tickets** as "Your bid", its bonus and time left ticking, and opens the live bid.
2. **Send a bid** (`/pay/bid`, `bid-screen.tsx`, titled Bid Credits): the amounts from the rules (the middle one picked first; the picked one blue); a soft-blue card with the start, the fall, the floor, when the bid ends and the bonus wait, and the credit from the start to the floor; **Send to**, empty at first with a black **Pick places** button, then "N places", their names and Change; a **Show my profile** switch, "Makes places more likely to accept"; the card the bid will charge ("… is charged only when a place accepts.", the guest's remembered card, else the first saved one), or Add a card. **Send bid** stays grey until at least `min_places` places are picked (a grey line says "Pick at least 2 places. The first to accept wins.") and a card exists. One request id per bid: a retry after a lost answer is the same bid; a refusal starts a new one. "You already have a live bid" opens that bid. The card's bank checks it for MX$0 on the press (MESITA-6760); a bank that wants the guest opens its own check, then the bid goes out.
3. **Pick places** (`pick-places-sheet.tsx`) is a tall sheet over Send a bid: grab bar, "Pick places", "N picked", ✕; a search on name and address; a map with a pin and name tag per place (blue when picked; tapping a pin picks it) and a black **Select all N** pill (N at most `max_places`; Clear all once all are picked); then the list: photo, name, a red heart on a place the guest saved, distance and address, a round tick. The list is the server's, nearest first. Picking past `max_places` says so. **Done · N places** returns.
4. **Live bid:** "Your bid is live" with the Live box; a blue card with the bonus now to two decimals ("35.21%"), the credit if a place accepted now, and the minutes left; then You pay, Places and when the bonus lands; the card it will charge ("Charged only if a place accepts") with **Change**; **Cancel bid** at the foot, after a confirm. The screen follows the bid it showed, so when a place accepts or the time runs out it turns into Accepted or Ended, never back into Send a bid. **Change** opens the Change card sheet (`change-card-sheet.tsx`): the saved cards, the current one marked "On your bid now" and not pickable, and Add a card. "Use <card>" has the bank check it for MX$0 while the bid stays live on its old card; a refused card is marked "Your bank refused it" and nothing moves; an approved one closes the sheet and the row reads "Approved. Your bid uses it now" ([Changing the card](overview.md#changing-the-card)).
5. **Accepted:** "<place> accepted" with the Paid, bonus pending box; the blue card with the credit and "Bonus ready at 18:40"; You paid; the bonus percent and amount; **See the ticket**.
6. **Ended:** Expired says no place accepted in time and nothing was charged; Cancelled and Failed say their own line. **Send a new bid** starts again.
7. **Tickets** (`/me/tickets`) reads **Visits · Vouchers · Bids · Gifts**; Bids shows only with the flag on. One row per bid, newest first: the place (the winner once won, else the one place or "N places"), the amount with the bonus now or the credit, and the status box. Empty: "No bids yet" with Send a bid.
8. **Bid ticket** (`/me/bid?id=`, `bid-ticket-screen.tsx`): the amount and its status box; Place, Paid, Bonus, Credit; a timeline (Bid made → Accepted → Paid → Bonus lands, with times; an ended bid ends at its status); **Reserve a table** at the place that won. The statuses are [The bid ticket](ticket.md).

## Words

The copy is under `bids.*` in the three catalogs (en, es-MX, pt-BR). Ticket-status words (Live, Sent, Search…) stay English, so the copy avoids them elsewhere ("Your bid", "Places", "Bid made"). "Bid Credits" stays English in every language, as the glossary keeps product names.

## A team member's push

A member of a place's team who taps a bid push lands on Business › Bids on that bid; see [The team's bid pushes](team-pushes.md). The Business screens themselves are [Bids on the Business side](business-app.md).

**Older builds.** A build from before the place read's `bids` field always draws the place screen's Bid Credits, and one from before the team push opens Me › Notifications for it.

**Tests** (money only): `features/pay/bids.test.ts` pins the falling bonus and the whole-peso rounding to the server's rule.
