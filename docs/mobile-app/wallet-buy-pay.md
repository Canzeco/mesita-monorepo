# The Wallet, Buy and Pay tabs

These are three of [Mesita Wallet](two-apps.md#mesita-wallet)'s four tabs. They show the guest's own places and no other: their cards in the **Wallet**, Buy Credits at each in **Buy**, Pay Bill at each in **Pay**. Which places those are is one rule on the server ([a guest's own places](../functions/my-places.md)). What the buttons open is [The money screens](buy-and-pay-screens.md). Mesita has the same Wallet as a tab of its own, and shares Scan and a place's card, below; its [Pay](../pay-bill/mobile-pay-tab.md) and Buy Credits list every place.

## The bar and the header

- **The bar** is dark (Pato, 2026-12-27, MESITA-8094): Wallet · Buy · Pay · Me, in that order. Resting items are soft, the lit one is an ink icon on the pink capsule with its word in white; Me wears the guest's photo and the count of what is new.
- **The header** of the four (`components/dark-header.tsx`) is a dark band with the wordmark and no page name, since the bar says which page it is. The wordmark opens the Wallet from the other three. On Wallet, Buy and Pay a credit card and the word **Method** at its right, white with no box, open Payment methods.

## The Wallet

`my-wallet-screen.tsx`, one page for both guest apps (MESITA-8174): Mesita Wallet's first tab, at `/`, and Mesita's Wallet tab, at `/wallet`. It has the Method button and no tickets: a place's tickets are inside its card. From top to bottom (the board `WalletF` of `designs/wallet-list/`, MESITA-8203):

- **Two tiles and no more**: green **Buy Credits** ("Get a bonus") and pink **Pay Bill** ("At the place"). They stand on the header's dark band, which runs down behind them and ends in round corners, as on [a place's card](#a-places-card). In Mesita Wallet they open the Buy and Pay tabs; in Mesita, Buy Credits opens the list of every place and Pay Bill the Pay tab. They stay while the cards scroll.
- **The guest's cards** in one stack, like a phone's wallet. The last used is in front and whole; the others show their head behind it.
- **Add card**, in grey under the stack, opens [Scan](#scan). In a browser, which has no Scan, it opens Buy Credits: buying at a new place adds its card.

- **A card** (`WalletCard`), in [the colour its place picked](../business-app/card-colour.md), has one structure everywhere: the place's picture and name at the left and the credits at the right; under the name what is pending, and at the card's foot, at the right, the wordmark, which the card in front covers on the others. What is pending is a bill, a purchase being confirmed or a refund (`cardNote`, the most pressing), and after it the bonus still to land, in green, so neither hides the other. All of it is one text style (`payLine`), as on the place's own card. No card shows a stamp or anything of Loyalty.
- **A tap** pushes that place's card, which slides in from the right as every pushed page does. Nothing opens in place.
- **With no card yet** there are no tiles. Mesita Wallet asks to scan a restaurant's QR, with Scan QR; Mesita says "No cards yet" and leads with Buy Credits, with Scan QR under it on a phone. Both offer to sign in another way, since the cards may be on the guest's other account.
- **A card is never removed** (Pato, 2026-12-27): no screen of the app removes a place.

## Buy and Pay

One screen (`own-places-screen.tsx`) over the guest's own places, with no search. The places where the button works come first, each half last used first; the rest are grey and locked.

- **Buy** has one Buy Credits button a place, into that place's offers.
- **Pay** has the green tip on top, which opens the Buy tab. Each Pay Bill button wears the QR mark and opens that place's QR (`/pay/code?placeId=`), a page above the tabs with no bar. An open bill is a dark **See your bill** button over the list.
- **A list that is empty or failed** never hides an open bill. There is no bid anywhere in this app.
- **Gift Credits** (`/wallet/send`) is the same list with Back in its header.
- **With no place yet** each says to scan a restaurant's QR, with Scan QR.

## Scan

`/scan` (`scan-screen.tsx`) is the camera, in both guest apps: the Wallet's Add card and Scan QR open it, on the phone alone. It has a light and a close button. Only a place's printed QR counts, `mesita.ai/w/<place id>` or, on older paper, `rewards.mesita.ai/<place id>` (`lib/place-code.ts`); any other says so and the camera stays on. Scanning is the guest's yes: the place is added at once (`consumer-my-place-add`) and its card opens. A refusal says why in one line: not a restaurant's code, or a place that does not accept prepayments right now (only a [Mesita Partner](../functions/my-places.md#the-three-doors) is added). A place's link opened in Mesita Wallet does not add by itself: Add this card (`/place/<id>/add`) asks for one tap.

## A place's card

`/wallet/place/<id>` (`place-card-screen.tsx`, MESITA-8095, MESITA-8099; the board `PlaceNext` of [the canvas](../design/mini-canvas.md)) is one screen for both apps, top to bottom:

- **The dark band** with a round Back.
- **The card** (`PlaceCard`), in the place's colour: the picture, name, address and credits. Under a rule, what waits there (a bill, a purchase being confirmed, a refund) and one line for each bonus still to land, the soonest first: a clock, the time left ("2 h 47 min") and the amount in green, three lines at most and then "+2 more". Under a second rule, the guest's name as they wrote it and the wordmark. The names, the times and the amounts are one text style (`payLine`); only the address is smaller.
- **Three squares of one size** (`Square`): **Buy Credits** in green with "Up to +20% bonus", the highest bonus on sale there now (`bestVoucherPct`; no line with none on sale); **Pay Bill** in pink with "At the place"; **Gift Credits** in white with "To a friend". They open the place's offers, its QR and Send Gift. One that is off there stays, dimmed, and reads Not available; a gift with nothing landed yet says why on a tap.
- **The place's tickets**, with no heading: **Vouchers · Bills · Gifts · Refunds** (`Tickets`, in the tabs of Me › Tickets), then How it works.

It has no Remove, stamps or Bids tab. In Mesita it also has View place, which opens the place's page; Mesita Wallet has no such page. A card whose place left Mesita, or whose credit is all locked, offers none of the three squares. Credit locked because the place's Partner account ended shows with a lock and a line saying Mesita pays when the restaurant pays; See your Refund opens [its ticket](../tickets/refund.md) ([Terminate a Partner account](../credit-lines/terminate-a-commerce-account.md)). A place that is not one of the guest's goes back to the Wallet.

The best bonus and the address come from the read the offers page makes (`consumer-place-get`); everything else from the wallet read and the guest's own places.

## With no connection

| Screen | State | What the guest sees |
| --- | --- | --- |
| Wallet | Nothing read yet | The header, then No connection and Try again; never an empty wallet, which would read as lost money |
| Wallet | Cards read before | The cards, under "Couldn't refresh. Last updated" and the time |
| Buy, Pay and Gift Credits | The same two | The page's header, then the same |
| A place's card | The place's read failed | The card with no address, and Buy Credits with no bonus line |
