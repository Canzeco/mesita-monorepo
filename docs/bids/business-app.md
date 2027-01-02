# Bids on the Business side

> **Not in the MVP** (MESITA-8235): bids are [switched off](launching-bids.md). This is how they work when on.

Where a place sees the bids guests send it and answers each, Not now or Accept: inside **Activity › Vouchers** (Prepayments on the phone), under the period and over the vouchers (MESITA-8036; a page of its own, Activity › Bids, before: `/activity/past-bids` and the phone's `past-bids` redirect there with `?open=`), the same on the web (business.mesita.ai, `apps/web-business`) and in the Mesita Business phone app (`apps/mobile/business`). The live bids are on top, then four numbers, the ended bids and How it works. Any team member sees the list; the owner and editors answer, a viewer cannot. Every figure is the server's (`business-bid-list`); the clients only format. With the `bids` flag off only the numbers, ended bids and Export show, at a place that was sent a bid, and Prepaid Vouchers has no Bid Credits row. The place switches bids on or off in Partner › Prepaid Vouchers (`place_settings.bids`, on by default).

## Where it sits

Bids is Activity's sub-page after Vouchers, on the web and the phone alike (MESITA-7644). It has no menu row of its own: the live bids, a page and the first row until then, moved in here (MESITA-7738). While bids are live at the place, the **Activity** row wears their count and opens on Bids instead of Customers, since a bid lives minutes: the web's rail and the phone's side menu each read `business-bid-list` with `scope: "live"` every 30 seconds while the app is in front. A 404 (the place does not take bids) hides only the count, never the row.

The old address `/bids` redirects here on both, keeping its `?open=`. The team's push still opens `/bids`, because a Business app built before MESITA-7738 answers a live bid only there.

## The page

From top to bottom, after the header: Live bids, the four numbers, Past bids, How it works.

- **Header.** The period, which cuts the numbers and the past bids and never the live ones, and Export: a CSV of both lists, paged through the History cursor, every cell passed through `safeCell`.
- **Four numbers.** Sent to you, live ones included; Accepted ("of N sent to you"); You received (green, "after Mesita's 5% fee": the price less Mesita's fee as each bid's charge carried it, before Stripe's fee); Credit you gave ("of it MX$… bonus"). Accepted and the two sums leave out a refunded or partly refunded purchase.
- **Live bids.** One line says the rule ("A guest asks two or more places. The first to accept in 10 minutes gets it.", the minutes from the server's `life_min`). Its foot carries the credit room ("MX$… of MX$… credits available") and the bids left ("Bid limit: 38 Small · 3 Big left", [Bids left](overview.md#bids-left)). Oldest first, so the bid closing soonest is on top (the server's order). Each bid: the guest (name and photo only with Show profile on, else "Private guest") and, for those who can accept, [who is bidding](#who-is-bidding), its size and fixed bonus ("Big Bid · +40% bonus"), the clock, Guest pays, You receive now (green), You owe in food (red), how many places it was sent to, the bid limit after this one, and two buttons: **Not now** and a wine **Accept**. Not now is final for that bid: the bid leaves the list at once, as does one whose Accept met a refused card; both read in Past bids when the bid ends. A bid left alone closes by itself. For a viewer the buttons are greyed with "Viewers can't accept." under them, and the row keeps counting down so they can call the owner: `business-bid-list` answers `can_accept` for the caller (the owner, editors and Mesita staff, `canEdit`), the web's panel follows it and the phone follows the seat's role, the same rule. For those who can, Accept is disabled when the room does not hold the credit ("Not enough credit available"), when the time is up, or while another Accept is out.
- **Past bids.** Every ended bid sent here in the period, newest first, 50 at a time (Older); "Showing N of M", M being the server's `stats.ended`. Columns: When · Bid (what was paid for how much food, and the size) · Bonus · You owe (red) · Your answer ("You said Not now", "The guest's card was declined") · Status (the ticket catalog's word and colour). A row opens the ticket. The live bids are not repeated in it.

**Polling.** The page reads the live list every 5 seconds while visible (web) or focused with the app in front (phone), never while an Accept or a Not now is out. The clock ticks locally from `seconds_left`; a bid at zero reads Expired before the server says so. A failed read keeps the last list and says "Couldn't refresh the bids". When a bid leaves the live list the whole page is read again, numbers and past bids too; a failed read keeps what is shown, so an open Accept window never closes under it.

## Who is bidding

A bid tells the place who is asking, so a local owner can value a guest for their history here and not only for the money. Under the guest's name on every live bid, in quiet type, for those who can accept: Instagram, then one line with two figures ("Visits here: 4 · Spent here: MX$3,200"), the same on the web (`BidWho`) and the phone (`Who` in `live-bid-block.tsx`).

- **Instagram**: the guest's @username, a link that opens Instagram. Only when Social itself would show that handle: a Public adult with a saved, shared handle ([Privacy levels](../social/privacy-levels.md)). Never a follower count: Mesita reads none from Instagram.
- **Visits here** and **Spent here**: the bills this guest paid at this place, and never at another, and their total, net of refunds. They are counted as Activity › Customers counts them, from the same rows (`place_visit_rows` of the place): a visit is a paid bill, the spend is bill + tip − refunded.

The row is always there, and each of the three always says something: its value, or one of three words.

| Word | When |
|---|---|
| **Private** | The guest bid with Show my profile off ("Private guest"), or their privacy is Private. All three read Private. |
| **None** | No Instagram that Social would show; no bill paid here. |
| **Not available** | The read failed, or the bid is past the 20 looked up. |

The rules:

- **A Private guest shares nothing.** With Show my profile off the guest is "Private guest" and is never looked up. With it on, a guest whose privacy is Private keeps the name and photo they chose to show, and the answer carries `facts_private: true` and no handle, no visits and no spend: their figures are never read. Who is Private is SQL's call alone, `consumer_social_level` and `place_shown_handle`, read as computed columns of `consumers`; if that read fails everyone reads as Private.
- Only for a caller who can accept: the owner, editors and Mesita staff (`canEdit`). A viewer's answer is what it was, the name and photo, and their read makes neither look-up; the row is not drawn for them.
- Only on a bid the place can still answer. An ended bid carries the name and photo alone.
- Never the guest's age, sex, phone or email: the door reads none of them.
- The line states facts about the guest's history at the place. It never ranks guests or tells the place whom to accept.

**Two reads, however many bids.** One read of `consumers` for the level and handle of every bidder, then one of `place_visit_rows` for the figures of those who are not Private (`readCustomerVisits` in `_shared/business/customer-list.ts`), summed in the door. Never a read per bid. One answer looks up at most 20 guests (`BID_WHO_CAP`), the oldest bids first, since they close soonest. If the figures' page comes back full (1,000 bills), the guests it may have cut read Not available, never a number that is too low. A failed read hides its part and never the bid. `bid-who.test.ts` pins, on the answer itself: the profile-off guest, the Private member with bills at the place, this place only, the single read, the failed privacy read and the viewer.

## Accept

A window (a `<dialog>` on the web, a sheet on the phone): "Accept Ana's bid?", its size and fixed bonus, what the place gets (green) and what it owes, now and in 3 hours (red), each one sentence, then **Go back** and **Accept**. Go back only closes the window; Not now is the page's own button. An accepted bid cannot be undone. Then:

- accepted: the window closes, the page reads again and the ticket opens;
- 202 processing: "The guest's payment is still going through", and the window waits until the bid leaves the live list;
- a 5xx or no answer: no failure is shown ("Checking whether this bid was accepted…"); the poll settles it, since the press may have charged the card;
- 404: the window closes (the bid is gone); any other refusal shows the server's sentence.

The press is never repeated, and the window cannot close while it is out. What the server does on Accept is [Accepting a bid and the charge](accepting.md).

## Not now

One press on the bid's row, no window: `business-bid-decline` with the place and the bid ([Not now](accepting.md#not-now)). The bid leaves the live list; a failed send says "Couldn't send your answer. Try again." and the bid stays.

## The ticket

Opened by a bid, live or past, or by `?open=<bidId>` (the link the team's pushes use): "Bid from Ana" and its status box; The deal (the pie; Size, Guest paid, Bonus, You owe Ana in red, You receive in green); What happened, the server's `timeline` (Came in, You accepted, Bonus lands, Ended). There is no "credit used" line: a spend is tied to a payment, not to the purchase the bid made. The statuses are [The bid ticket](ticket.md).

## The read

`business-bid-list`, body `{ place_id, scope?: "live" | "full", before?: { created_at, id } }`, any team member:

- `live` answers `{ place_credit, bids_left, life_min, live }`: `bids_left` is `{ small, big }`, what the place's room still holds of each size;
- `full` adds `history` (bids not live or accepting, `(created_at, id)` descending), `next` (the cursor, or null) and `stats` (`live`, `sent`, `ended`, `accepted`, `received_cents`, `credit_cents`, `bonus_cents`, read page by page to the end).

Each bid carries its `size` (`small` or `big`), `place_cents`, `fee_cents`, `give_cents` (credit − place cents), `credit_cents`, `fits` (the room holds it), `your_answer` (null, `not_now`, `card_declined` or `accepted`), `bids_left_after` (bids of this size left once this one is accepted), `places_count` (read past the 1,000-row cap), the `timeline` and the guest: `{ private: true, label }` or `{ private: false, name, avatar_url }`, plus `facts_private`, `instagram`, `visits` and `spent_cents` on a live bid for a caller who can accept ([Who is bidding](#who-is-bidding); the three null when the guest is Private, each null when there is none or its read failed). The answer also carries `currency`, the place's own (lower case): the credit room and the four numbers are in it, and the apps format the page in it. Times read in `America/Mexico_City`: the list carries no timezone, so a place in dollars reads its bids' times in Mexico City's too. A bid being charged by another place, or past its time and not yet swept, is in neither list for up to a minute, until the cron moves it. A live bid this place already answered is in neither list until it ends.

## Files

- Web: `apps/web-business/src/app/(console)/places/[id]/activity/past-bids/` (`page.tsx`, `PastBidsPanel`, `LiveBids`, `AcceptDialog`, `BidTicket`, `BidPie`, `parts.tsx` with `BidGuest` and `BidWho`), `src/lib/bids.ts`, `src/lib/use-live-bids.ts`, the words in `src/i18n/locales/bids/`; the Bid row of Prepaid Vouchers (`places/[id]/payments/SwitchesTable.tsx`, drawn by `PaymentsPanel.tsx`).
- Phone: `apps/mobile/business/src/features/business/bids/` (`live-bids`, `accept-sheet`, `bid-pie`, `bid-ticket-sheet`, `live-bid-block`, `api`) and `features/business/screens/past-bids-screen.tsx`.
- Server: `_shared/wallet/bids.ts` (`listPlaceBids`, `placeBidStats`, `parseBidListBody`, `bidsLeftBySize`, `bidGuest`), `_shared/wallet/bid-accept.ts` (`acceptBid`, `declineBid`) and `_shared/wallet/bid-view.ts` (`bidTimeline`).
