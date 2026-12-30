# The wallet canvas (first drawn for Mini)

The app these boards were drawn for, Mesita Mini, was dropped on 2026-12-29 ([The phone apps](../mobile-app/two-apps.md)); Mesita wears these screens.

`designs/mini-wallet/`: the design of the four tabs and a place, drawn 2026-12-27 and redrawn 2026-12-28, with sample places and no real data. Eight boards, linked to each other:

- **Wallet** (`CardsTint`): the dark header with the wordmark and a Method chip, the stacked cards, each with its credits and its pending bonuses, and the dark bottom bar Wallet · Buy · Pay · Me.
- **Buy** (`BuyPick1`): the same header, then the guest's places, each with its credits and its vouchers Small +5%, Medium +10% and Big +20%.
- **Pay: choose a place** (`PayPick1`): the same header, then the guest's places, each with its credits and a Pay Bill button.
- **Pay: your QR** (`PayQr1`): the QR for the place chosen, shown to the waiter.
- **Me** (`Me3`): six tiles, Profile, Instagram, Method, Notifications, Reservations and Settings. Not what Mesita's Me has: that is nine cells and the Discovery button.
- **A place: Card** (`PlaceNext`): a dark band with Back; the place's card in a light tint: its picture, name, address and credits, one line for each pending bonus (a clock, the time left, the amount in green), then the guest's name as written and the wordmark. Under it three square buttons of one size, Buy Credits in green ("Up to +20% bonus"), Pay Bill in pink ("At the place") and Gift Credits in white ("To a friend"), and the place's tickets in four tabs, Vouchers · Bills · Gifts · Refunds, with no heading over them.
- **A place: Buy** (`Offers1`): the three vouchers and the pay button.
- **A place: Place** (`Place1`): the place's profile.

No board shows a stamp or a cashback line. The three boards of a place draw a switch Card · Place in the band; the build has no switch, since the card leads to no place page ([Mobile Discovery](../mobile-app/mobile-discovery.md)). What the build takes from the boards and what it does not is in the comments of MESITA-8089 and MESITA-8095; sizes, weights and corners follow the [design system](design-system.md), not the boards. The card's colour is the one its place picks ([The card's colour](../business-app/card-colour.md)), not the boards' one tint.
