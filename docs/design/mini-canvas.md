# Mini's canvas

`designs/mini-wallet/`: the design of 2026-12-27 for Mini's four pages and a place, with sample places and no real data. Seven boards, linked to each other:

- **Wallet** (`CardsTint`): the dark header with the wordmark, the stacked cards, each with its credits and its pending bonuses, and the dark bottom bar Wallet · Buy · Pay · Me.
- **Buy** (`BuyPick1`): the guest's places, each with its vouchers Small +5%, Medium +10% and Big +20%.
- **Pay** (`PayQr1`): the QR at once, "Show this to your waiter", and the guest's credits by place.
- **Me** (`Me3`): the tiles, with Payment method and without Tickets.
- **A place: Card** (`PlaceNext`): the switch Card · Buy · Place, the card with its pending bonuses, three square buttons (Buy Credits, Pay Bill in pink, Gift Credits) and the place's tickets in tabs Vouchers · Bills · Gifts · Refunds.
- **A place: Buy** (`Offers1`): the three vouchers and the pay button.
- **A place: Place** (`Place1`): the place's profile.

No board shows a stamp or a cashback line. What the build takes from them and what it does not is in the comments of MESITA-8089: Mini has no page for a place yet, so the first build's switch is Card · Buy; the Buy tab starts with one Buy Credits button a place; sizes, weights and corners follow the [design system](design-system.md), not the boards. Still open: one ground for every card or a tint per place, and one header look across the four tabs.
