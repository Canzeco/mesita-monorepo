# Bids on the Business side

Where a place sees the bids guests send it and accepts one: Monitor › Bids in Business, the same page on the web (business.mesita.ai, `apps/web-business`) and on the phone's Business side (`apps/mobile`). Any team member sees the list; only the owner can accept. Every figure is the server's (`business-bid-list`); the clients only format. With the `bids` flag off the tab is not in the menu, `/places/<id>/bids` is a 404 and the phone's route goes to the place's first page. The place switches bids on or off in Payments › Bids (`place_settings.bids`, on by default).

## Where it sits

A Monitor tab after Vouchers, with a hand-and-coins icon. While bids are live at the place, the menu row wears a green "N live" box: the web's rail and the phone's side menu each read `business-bid-list` with `scope: "live"` every 30 seconds while the app is in front. A 404 (the place does not take bids) hides only the box, never the row.

## The page

Top to bottom, the same on the web and the phone:

- **Header.** "Settings in Payments" (to Payments › Bids) and, on the web, Export: a CSV of both lists, paged through the History cursor, every cell passed through `safeCell`.
- **Four numbers.** Live now; Accepted ("of N sent to you"); You received (green: the sum of the prices, which the place's own Stripe account took whole, before Stripe's fee), with "you owe Mesita 10%: MX$…" under it (the fee, billed monthly: [Mesita's fee](mesitas-fee.md)); Credit you gave ("of it MX$… bonus"). Accepted and the two sums leave out a refunded or partly refunded purchase.
- **Live now.** Its header carries the credit room ("MX$… of MX$… credits available"). Each bid: the guest (name and photo only with Show profile on, else "Private guest"), what they pay, the bonus now with "falling", You owe in food (red, the credit), You receive now (green, the whole price, with "Mesita's fee MX$100, billed monthly" under it), the clock and a bold amber "N places competing". From the `lg` breakpoint the web draws a table; below it, and on the phone, a block with the amber box and a full-height green Accept beside it. Accept is left out for an editor, and disabled when the room does not hold the credit ("Not enough credit available"), when the time is up, or while another Accept is out.
- **History.** Every other bid sent here, newest first, 50 at a time (Older); "Showing N of M", M being the server's `stats.ended`. Columns: When · Guest paid · Bonus · Credit you owe (red) · Status (the ticket catalog's word and colour). A row opens the ticket.

**Polling.** The page reads the live list every 5 seconds while visible (web) or focused with the app in front (phone), never while an Accept is out. The clock ticks locally from `seconds_left`; a bid at zero reads Expired before the server says so. A failed read keeps the last list and says "Couldn't refresh the bids". When a bid leaves the live list the whole page is read again.

## Accept

A window (a `<dialog>` on the web, a sheet on the phone): "Accept Ana's bid?", "Bonus now 41.00%, still falling.", a pie (green: the price the place receives now; red: the bonus; the credit inside), three lines — "You receive **MX$1,000** now" (green), "Mesita's fee MX$100, billed monthly", "You owe the guest MX$1,410 in food" (red) — and one sentence: "You are accepting **MX$1,000** now for **MX$1,410 of your credits**: MX$1,000 now and the MX$410 bonus in 1 hour. Mesita's fee is MX$100, billed monthly. This cannot be undone." The words say "owe in food", never cash: the place pays its credit in food. Then:

- accepted: the window closes, the page reads again and the ticket opens;
- 202 processing: "The guest's payment is still going through", and the window waits until the bid leaves the live list;
- a 5xx or no answer: no failure is shown ("Checking whether this bid was accepted…"); the poll settles it, since the press may have charged the card;
- 404: the window closes (the bid is gone); any other refusal shows the server's sentence.

The press is never repeated, and the window cannot close while it is out. What the server does on Accept is [Accepting a bid and the charge](accepting.md).

## The ticket

Opened by a row or by `?open=<bidId>` (the link the team's pushes use): "Bid from Ana" and its status box; The deal (the pie; Guest paid, Bonus, Credit you owe Ana in red, You receive in green, the whole price; Mesita's fee, billed monthly); What happened, the server's `timeline` (Came in, You accepted, Bonus lands, Ended). There is no "credit used" line: a spend is tied to a payment, not to the purchase the bid made. The statuses are [The bid ticket](ticket.md).

## The read

`business-bid-list`, body `{ place_id, scope?: "live" | "full", before?: { created_at, id } }`, any team member:

- `live` answers `{ place_credit, live }`;
- `full` adds `history` (bids not live or accepting, `(created_at, id)` descending), `next` (the cursor, or null) and `stats` (`live`, `sent`, `ended`, `accepted`, `received_cents` (the sum of prices), `fee_cents` (the sum of Mesita's 10%, owed), `credit_cents`, `bonus_cents`, read page by page to the end).

Each bid carries `amount_cents` (the price: what the place receives now, before Stripe's fee), `fee_cents` (Mesita's 10%, owed and billed monthly, `bidFeeCents`), `credit_cents`, `fits` (the room holds it), `places_count` (read past the 1,000-row cap), the `timeline` and the guest. Times read in `America/Mexico_City`: bids are pesos only and the list carries no timezone. A bid being charged by another place, or past its time and not yet swept, is in neither list for up to a minute, until the cron moves it. Accept's 200 answers the won bid with the same `fee_cents`.

`place_cents` (price − 10%) and `give_cents` (credit − that) are still answered, deprecated: phone builds already in stores read them, no current screen does, and nobody is paid MX$900. They go once those builds are gone.

## Files

- Web: `apps/web-business/src/app/(console)/places/[id]/bids/` (`page.tsx`, `BidsPanel`, `AcceptDialog`, `BidTicket`, `BidPie`), `src/lib/bids.ts`, `src/lib/use-live-bids.ts`, the words in `src/i18n/locales/bids/`; the Bid row of Payments › Switches (`places/[id]/payments/SwitchesTable.tsx`, drawn by `PaymentsPanel.tsx`).
- Phone: `apps/mobile/src/features/business/bids/` (`accept-sheet`, `bid-pie`, `bid-ticket-sheet`, `live-bid-block`, `api`) and `features/business/screens/bids-screen.tsx`.
- Server: `_shared/wallet/bids.ts` (`listPlaceBids`, `placeBidStats`, `bidFeeCents`, `parseBidListBody`, `bidTimeline`).
- The Inbox's live-bid cards (web `places/[id]/inbox/page.tsx`, phone `screens/inbox-screen.tsx`) read the same `amount_cents` for You receive.
