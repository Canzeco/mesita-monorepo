# B2.6 Bids (Monitor › Bids)

Where a place sees the bids guests send it and accepts one. The money rules are Docs › Credits, [Bids](../credits/bids.md); the ticket is Docs › Tickets, [Bid](../tickets/bid.md). Behind the `bids` flag: off, the tab is not in the menu, `/places/<id>/bids` is a 404 and the phone's route goes to the place's first page.

**Where it sits.** A Monitor tab after Vouchers, the `HandCoinsIcon` on the web and lucide `hand-coins` on the phone. When bids are live here, the menu row wears a green "N live" box: the web's rail and the phone's side menu each read `business-bid-list` with `scope: "live"` every 30 seconds while the app is in front. A 404 (the place does not take bids) hides only the box, never the row.

**The page.** Top to bottom, the same on the web and the phone:

- **The header.** "Settings in Payments" (to Payments › Bids) and, on the web, Export (CSV of both lists, paged through the History cursor; every cell passes `safeCell`).
- **Four numbers.** Live now; Accepted ("of N sent to you"); You received (green, "after Mesita's 10% fee": the price less Mesita's 10%, before Stripe's fee); Credit you gave ("of it MX$… bonus"). Accepted and the two sums leave out a refunded or partly refunded purchase. All from `stats`.
- **Live now.** Its header carries the credit room ("MX$… of MX$… credits available"). Each bid: the guest (name and photo only with Show profile on, else "Private guest"), what they pay, the bonus now with "falling", Credit you owe (red), You receive (green), the clock and a bold amber "N places competing". From lg the web draws a table; below lg, and on the phone, a block with the amber box and a full-height green Accept beside it. Accept is left out for an editor and disabled when the room does not hold the credit ("Not enough credit available"), when the time is up, or while another Accept is open.
- **History.** Every other bid sent here, newest first, 50 at a time (Older); "Showing N of M", M being the server's `stats.ended` (every bid here past live and accepting). When · Guest paid · Bonus · Credit you owe (red) · Status (the ticket catalog's word and colour). A row opens the ticket.

**Polling.** The page reads the live list every 5 seconds while it is visible (web) or focused with the app in front (phone), and never while an Accept is out. The clock ticks locally from `seconds_left`; a bid at zero reads Expired before the server says so. A failed read keeps the last list and says "Couldn't refresh the bids". When a bid leaves the live list the whole page is read again.

**Accept.** A window (web `<dialog>`, phone sheet): "Accept Ana's bid?", "Bonus now 35.21%, still falling.", the pie (green: the cash; red: the rest; "Credits MX$1,704" inside), You get now (green) and You give away (red), and the sentence "You are accepting **MX$950 in cash** in exchange for **MX$1,704 of your credits**: MX$1,000 now and the MX$704 bonus in 3 hours. This cannot be undone." Then:

- accepted: the window closes, the page reads again and the ticket opens;
- 202 processing: "The guest's payment is still going through", and the window waits until the bid leaves the live list;
- a 5xx or no answer: no failure is shown ("Checking whether this bid was accepted…"); the poll settles it, as the press may have charged the card;
- 404: the window closes (the bid is gone); any other refusal shows the server's sentence.

The press is never repeated, and the window cannot close while it is out.

**The ticket.** Opened by a row or by `?open=<bidId>` (the deep link the bid pushes use): "Bid from Ana" and its status box; The deal (the pie; Guest paid, Bonus, Credit you owe Ana in red, You receive in green); What happened, the server's `timeline` (Came in, You accepted, Bonus lands, Ended). There is no "credit used" line: a spend is tied to a payment, not to the purchase the bid made.

**Every figure is the server's.** `business-bid-list` answers each bid's `place_cents`, `give_cents` (credit − place cents), `credit_cents`, `fits`, `places_count`, `timeline` and the guest; the clients only format. Times read in `America/Mexico_City`: bids are pesos only and the list answers no timezone.

**The read.** Body `{ place_id, scope?: "live" | "full", before?: { created_at, id } }`. `live` answers `{ place_credit, live }`; `full` adds `history` (bids not live or accepting, `(created_at, id)` descending), `next` (the cursor, or null) and `stats` (`live`, `sent`, `ended`, `accepted`, `received_cents`, `credit_cents`, `bonus_cents`; read page by page to the end). `places_count` is read page by page too, past the 1,000-row cap. A bid being charged by another place, or past its time and not yet swept, is in neither list for up to a minute, until the cron moves it.

**Files.** Web: `app/(console)/places/[id]/bids/` (page, `BidsPanel`, `AcceptDialog`, `BidTicket`, `BidPie`), `lib/bids.ts`, `lib/use-live-bids.ts`. Phone: `features/business/bids/` and `screens/bids-screen.tsx`. Server: `_shared/wallet/bids.ts` (`listPlaceBids`, `placeBidStats`, `parseBidListBody`).
