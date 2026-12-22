# Bids on the Business side

Where a place sees the bids guests send it and accepts one: two pages, the same on the web (business.mesita.ai, `apps/web-business`) and on the phone's Business side (`apps/mobile`): **Bids** (`/bids`) holds the live bids, **Activity › Bids** (`/activity/past-bids` on the web, `past-bids` on the phone) the four numbers and every bid sent. Any team member sees the list; the owner and editors accept, a viewer cannot. Every figure is the server's (`business-bid-list`); the clients only format. With the `bids` flag off the tab is not in the menu, `/places/<id>/bids` and `/places/<id>/activity/past-bids` are a 404 and the phone goes to Activity › Customers. The place switches bids on or off in Commerce › Bids (`place_settings.bids`, on by default).

## Where it sits

Bids is the first menu row, where a place opens; past bids are Activity's tab after Vouchers, on the web and the phone alike (MESITA-7644); the Activity row opens on Customers. While bids are live at the place, the row wears a wine count: the web's rail and the phone's side menu each read `business-bid-list` with `scope: "live"` every 30 seconds while the app is in front. A 404 (the place does not take bids) hides only the box, never the row.

## The pages

Live now is `/bids`, with "How it works" under it; the rest is Activity › Bids:

- **Header.** "Settings in Commerce" (to Commerce › Bids) and, on past bids, Export: a CSV of both lists, paged through the History cursor, every cell passed through `safeCell`.
- **Four numbers.** Live now; Accepted ("of N sent to you"); You received (green, "after Mesita's 5% fee": the price less Mesita's fee as each bid's charge carried it, before Stripe's fee); Credit you gave ("of it MX$… bonus"). Accepted and the two sums leave out a refunded or partly refunded purchase.
- **Live now.** Its header carries the credit room ("MX$… of MX$… credits available"). Oldest first, so the bid closing soonest is on top (the server's order). Each bid: the guest (name and photo only with Show profile on, else "Private guest"), what they pay, the bonus now with "falling", or "lowest" once it reached the floor and holds there until the hour is up, Credit you owe (red), You receive (green), the clock and a bold amber "N places competing". From the `lg` breakpoint the web draws a table; below it, and on the phone, a stacked block with a wine Accept. For a viewer Accept is greyed with "Viewers can't accept." under it, and the row keeps counting down so they can call the owner: `business-bid-list` answers `can_accept` for the caller (the owner, editors and Mesita staff, `canEdit`), the web's panel follows it and the phone follows the seat's role, the same rule. For those who can, Accept is disabled when the room does not hold the credit ("Not enough credit available"), when the time is up, or while another Accept is out.
- **History.** Every other bid sent here, newest first, 50 at a time (Older); "Showing N of M", M being the server's `stats.ended`. Columns: When · Guest paid · Bonus · Credit you owe (red) · Status (the ticket catalog's word and colour). A row opens the ticket. The live bids are listed above them, newest first too.

**Polling.** The page reads the live list every 5 seconds while visible (web) or focused with the app in front (phone), never while an Accept is out. The clock ticks locally from `seconds_left`; a bid at zero reads Expired before the server says so. A failed read keeps the last list and says "Couldn't refresh the bids". When a bid leaves the live list the whole page is read again.

## Accept

A window (a `<dialog>` on the web, a sheet on the phone): "Accept Ana's bid?", "Bonus now 35.21%, still falling." ("Bonus now 20.00%, the lowest it goes." at the floor), what the place gets (green) and what it owes, now and in 1 hour (red), each one sentence. An accepted bid cannot be undone. Then:

- accepted: the window closes, the page reads again and the ticket opens;
- 202 processing: "The guest's payment is still going through", and the window waits until the bid leaves the live list;
- a 5xx or no answer: no failure is shown ("Checking whether this bid was accepted…"); the poll settles it, since the press may have charged the card;
- 404: the window closes (the bid is gone); any other refusal shows the server's sentence.

The press is never repeated, and the window cannot close while it is out. What the server does on Accept is [Accepting a bid and the charge](accepting.md).

## The ticket

Opened by a row or by `?open=<bidId>` (the link the team's pushes use): "Bid from Ana" and its status box; The deal (the pie; Guest paid, Bonus, Credit you owe Ana in red, You receive in green); What happened, the server's `timeline` (Came in, You accepted, Bonus lands, Ended). There is no "credit used" line: a spend is tied to a payment, not to the purchase the bid made. The statuses are [The bid ticket](ticket.md).

## The read

`business-bid-list`, body `{ place_id, scope?: "live" | "full", before?: { created_at, id } }`, any team member:

- `live` answers `{ place_credit, live }`;
- `full` adds `history` (bids not live or accepting, `(created_at, id)` descending), `next` (the cursor, or null) and `stats` (`live`, `sent`, `ended`, `accepted`, `received_cents`, `credit_cents`, `bonus_cents`, read page by page to the end).

Each bid carries `place_cents`, `give_cents` (credit − place cents), `credit_cents`, `fits` (the room holds it), `places_count` (read past the 1,000-row cap), the `timeline` and the guest. The answer also carries `currency`, the place's own (lower case): the credit room and the four numbers are in it, and the apps format the page in it. Times read in `America/Mexico_City`: the list carries no timezone, so a place in dollars reads its bids' times in Mexico City's too. A bid being charged by another place, or past its time and not yet swept, is in neither list for up to a minute, until the cron moves it.

## Files

- Web: `apps/web-business/src/app/(console)/places/[id]/bids/` (`page.tsx`, `BidsPanel`, `AcceptDialog`, `BidTicket`, `BidPie`) and `…/activity/past-bids/` (`PastBidsPanel`), `src/lib/bids.ts`, `src/lib/use-live-bids.ts`, the words in `src/i18n/locales/bids/`; the Bid row of Commerce › Switches (`places/[id]/payments/SwitchesTable.tsx`, drawn by `PaymentsPanel.tsx`).
- Phone: `apps/mobile/business/src/features/business/bids/` (`accept-sheet`, `bid-pie`, `bid-ticket-sheet`, `live-bid-block`, `api`) and `features/business/screens/` (`bids-screen.tsx`, `past-bids-screen.tsx`).
- Server: `_shared/wallet/bids.ts` (`listPlaceBids`, `placeBidStats`, `parseBidListBody`) and `_shared/wallet/bid-view.ts` (`bidTimeline`).
