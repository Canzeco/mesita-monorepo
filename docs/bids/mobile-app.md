# Bid Credits on the phone

The guest's side of Bids lives in the phone app (`apps/mobile`): a blue tile on the Pay tab, a screen to send a bid, a page to pick places, the live bid with its falling bonus, and the bid's ticket. Every number on these screens is the server's; the phone only formats and ticks it. With the `bids` flag off, `consumer-bids-list` answers 404 `not_available` and the phone shows no Bid Credits tile, no Bids tab and no live bid. The place screen draws its Bid Credits button only where the place read's `bids` is true ([How a bid works](overview.md)).

Bid Credits is **blue** everywhere (`colors.bid`, white words; the soft pill is `colors.onBidSoft`). Yellow belongs to Premier.

## One read

`consumer-bids-list` answers everything the screens need: the rules (amounts, start, floor, fall per minute, minutes at the floor, the least and most places, the wait before the bonus), the places that take a bid now, the names of the places on the guest's bids, and the guest's bids. The phone sends its point rounded to 3 decimals; the server uses it for distance and drops it.

`readBids` in `apps/mobile/src/features/pay/bids.ts` reads it under the query key `["bids", …]`. While a bid is live and the screen is in front it reads again every 5 seconds (`LIVE_READ_MS` in `use-bids.ts`), so a place that accepts shows within 5 seconds. Between two reads the bonus ticks every second from the server's read (`bonusBpsAt`: the bonus it read less what fell since, stopped at the floor). It counts from the read, never from the phone's own clock against the bid's end, so a hold at the floor (`hold_min`, 0 today) would still read right. Accept fixes the real bonus on the server.

## The screens

1. **Pay's tile.** With the flag on, Pay shows **Bid Credits** (blue) beside Buy Credits (green). A live bid is the first row of the Pay tab, its time left and bonus ticking, and opens the live bid ([The Pay tab](../pay-bill/mobile-pay-tab.md)).
2. **Bid Credits** (`/pay/bid`, `bid-screen.tsx`): a blue card says what the guest pays, the least and the most they get, and "Bonus from 20% to 50%", over the amounts from the rules (the middle one picked first; the picked one black). A white card holds three rows: **Send to** ("Pick at least 2 places", then the picked names), the **Show my profile** switch ("Places accept more often"), and **Method**, the card the bid will charge (the remembered card, else the first saved one; it opens the saved cards, or Add a card when there is none). Under it one line says how fast the bonus drops, and **How it works** opens its page. **Send bid** stays faint until at least `min_places` places are picked and a card is set; the line under it says the guest pays only when a place accepts. One request id per bid: a retry after a lost answer is the same bid; a refusal starts a new one. "You already have a live bid" opens that bid. The card's bank checks it for MX$0 on the press (MESITA-6760); a bank that wants the guest opens its own check, then the bid goes out.
   - **How it works** (`/pay/bid-how`, `bid-how-screen.tsx`) draws the bonus falling over the bid's life, then five steps. Its numbers are the rules', so a longer life or a hold at the floor redraws it.
3. **Pick places** (`pick-places-sheet.tsx`) is a page over Bid Credits: a search on name and address; a map with a dot and name tag per place (blue when picked; tapping one picks it) and a black **Select all N** pill (N at most `max_places`; Clear all once all are picked); "N picked" beside the most allowed; then the list: photo, name, a red heart on a place the guest saved, distance and address, a round tick. The list is the server's, nearest first. Searching hides the map, counts the results and bolds the typed words; Cancel ends it. Picking past `max_places` says so. **Done · N places** returns.
4. **Live bid** (`bid-live.tsx`): a black strip with the bonus if a place accepted now, to three decimals and moving 20 times a second (display only); what the guest pays, what they get at once and the bonus that follows; the fall drawn as a line with a dot where it is now, and the time left. Under it the places it waits for, with distance. The foot holds the card it will charge ("Charged only if a place accepts") with **Change**, and **Cancel bid**, after a confirm. The clock counts from the first read it sees and keeps that count while the next reads agree, so the percent never steps back up. The screen follows the bid it showed, so when a place accepts or the time runs out it turns into Accepted or Ended, never back into a new bid. **Change** opens the Change card sheet (`change-card-sheet.tsx`): the saved cards, the current one selected and marked "On your bid now", and Add a card. "Use <card>" has the bank check it for MX$0 while the bid stays live on its old card; a refused card is marked "Your bank refused it" and nothing moves; an approved one closes the sheet and the row reads "Approved. Your bid uses it now" ([Changing the card](overview.md#changing-the-card)).
5. **Accepted:** "<place> accepted" with the Paid, bonus pending box; the blue card with the credit and "Bonus ready at 18:40"; You paid; the bonus percent and amount; **See the ticket**.
6. **Ended:** Expired says no place accepted in time and nothing was charged; Cancelled and Failed say their own line. **Send a new bid** starts again.
7. **Tickets** (`/me/tickets`) lists bids under All and under its Bids filter, which shows only with the flag on: the place (the winner once won, else the one place or "N places"), the bonus now while live, the credit once won, and the status box. The place's own credits page has the same Bids tab, with the bids that place won and the ones sent to it that no other place won.
8. **Bid ticket** (`/me/bid?id=`, `bid-ticket-screen.tsx`): the amount and its status box; Place, Paid, Bonus, Credit; a timeline (Bid made → Accepted → Paid → Bonus lands, with times; an ended bid ends at its status); **Reserve a table** at the place that won. The statuses are [The bid ticket](ticket.md).

## Words

The copy is under `bids.*` in the three catalogs (en, es-MX, pt-BR). Ticket-status words (Live, Sent, Search…) stay English, so the copy avoids them elsewhere ("Your bid", "Places", "Bid made"). "Bid Credits" stays English in every language, as the glossary keeps product names.

## A team member's push

A member of a place's team who taps a bid push lands on Business › Bids on that bid; see [The team's bid pushes](team-pushes.md). The Business screens themselves are [Bids on the Business side](business-app.md).

**Older builds.** A build from before the place read's `bids` field always draws the place screen's Bid Credits, and one from before the team push opens Me › Notifications for it.

**Tests** (money only): `features/pay/bids.test.ts` pins the falling bonus and the whole-peso rounding to the server's rule.
