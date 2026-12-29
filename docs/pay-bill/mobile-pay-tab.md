# The phone's Pay tab

**Hidden since 2026-12-28 (MESITA-8122).** Mesita's bar is Wallet · Buy · Pay · Me, and its Pay tab is the list of the guest's own places ([The money screens](../mobile-app/buy-and-pay-screens.md#the-buy-and-pay-tabs)). The page below is kept in the code and comes back when Discovery returns to the bar ([Mobile Discovery](../mobile-app/mobile-discovery.md#bringing-discovery-back-to-the-bar)).

Here the Pay tab is where a guest starts every money action, and where their cards are: one for each place they hold credits at. This page is the tab's look in Mesita; what each button opens, including Pay Bill's QR screen, is [Mobile app › the money screens](../mobile-app/buy-and-pay-screens.md), and Mesita Mini has its own tabs ([Mesita Mini](../mobile-app/mesita-mini.md)). The tab is drawn in `apps/mobile/shared/src/features/pay/screens/pay-screen.tsx`, its black box in `cards-box.tsx` beside it.

The look is the canvas Pato approved on 2026-12-28 (MESITA-8099), kept in the repo ([its canvas](#its-canvas)). It follows Mesita Mini's, so the two apps read as one. Top to bottom:

- **The header** is Mini's (`MiniHeader`): black, the wordmark, and a **Method** chip that opens Payment methods (`/pay/methods`). The chip stands on Pay and on the Buy Credits and Pay Bill lists. No chip says where the guest is: the location is set in Me.
- **Buy Credits · Pay Bill**, two equal tiles in one row, each a black circle with its mark in the tile's color, its name and what it does. **Buy Credits** is green, with a percent, "Prepay and get a bonus". **Pay Bill** is pink, with a QR, "With credits or outside": a bill is never charged to a card here. Each opens its list of places.
- **With an open bill** the pink tile reads **See your bill**, the place, the amount and the bill's state with its time left, one line each, and opens its QR screen. It reads the open bill again while the tab is in front.
- **The live bid**, only while one is live: a white row with the time left, ticking, and the bid's size and fixed bonus ("Big Bid · +40% Bonus"). It opens the sent bid.
- **The black box** fills the rest of the page with the guest's cards.

There is no Gift Credits tile (it is inside each card), no Method tile and no Tickets tile (a place's tickets are inside its card; all of them are at Me › Tickets).

## The black box

- **The cards** are one stack (`CardStack`, in `features/wallet`), newest movement first: each shows its picture, name, address and the credits ready now, with a small green clock when a bonus is still to land; the last one shows whole. The clock's time and amount are inside the card. A tap opens that place's card (`/wallet/place/<id>`).
- **They scroll inside the box**, so the tiles stay put, with a thin light bar always at the right while they overflow (`ThinScroll`; the platform's own bar is hidden because iOS cannot keep it showing). The margin is 12 on every side. Where the tiles leave less than the search row and one whole card, on a small phone or with large letters, the whole page scrolls instead.
- **The search** on top filters the cards on the phone by the place's name, accents or not. It never asks the server.
- **The white +** adds nothing. It opens **How to add a card**: a card adds itself when the guest has credits at a place, bought there or received as a gift. Its Buy credits line opens the Buy Credits list.
- **No cards:** "No cards yet", one line that says how one gets here, and an **Add a card** button that opens the same sheet; no search. While a first purchase is being confirmed the box says that instead.
- **A read that failed** says so with Try again, never "No cards yet"; the cards last read stay while a new read fails.

"Credits", "Pay Bill" and "Tickets" stay English in every language, as the glossary keeps product names.

## Its canvas

`designs/pay-page/` holds seven boards with sample places and no real data: Pay, a card after tapping it, Buy Credits and Pay Bill choosing a place, Pay with no cards, Pay with an open bill, and what the + opens.
