# The phone's Pay tab

The Pay tab of Mesita, on the phone and at app.mesita.ai, is for paying a bill, and nothing else: it is Pay Bill's list of every place (Pato, 2026-12-30, MESITA-8174). The guest's cards are the tab beside it, [Wallet](../mobile-app/wallet-buy-pay.md#the-wallet). Mesita Wallet's own Pay tab does the same over the guest's places alone ([The Wallet, Buy and Pay tabs](../mobile-app/wallet-buy-pay.md)). The page is `places-screen.tsx` in `apps/mobile/shared/src/features/pay/screens`, the same file that lists places for Buy Credits. Top to bottom:

- **The header** is dark (`DarkHeader`): the wordmark, which opens the Wallet, and a **Method** chip that opens Payment methods (`/pay/methods`). No chip says where the guest is.
- **The green tip**, "Buy credits first and get a bonus.", opens the Buy Credits list.
- **See your bill**, a dark button, only while a bill waits for the guest: it opens that bill's QR screen. The open bill is read again every 10 s while the tab is in front.
- **The live bid**, only while one is live: a white row with the time left, ticking, and the bid's size and fixed bonus ("Big Bid · +40% Bonus"). It opens the sent bid.
- **The search and the places**, the guest's own first, each with one Pay Bill button that opens its QR ([The place lists](../mobile-app/buy-and-pay-screens.md#the-place-lists)). A bill is never charged to a card here.

Buy Credits is the green tip here and the green button on Wallet. Gift Credits is inside each card. A place's tickets are inside its card; all of them are at Me › Tickets. With Payments off neither tab is in the bar, and their addresses open Guide.

"Credits", "Pay Bill" and "Tickets" stay English in every language, as the glossary keeps product names.

The page before this one, with two tiles over a black box of cards, is drawn in `designs/pay-page/` (MESITA-8099).
