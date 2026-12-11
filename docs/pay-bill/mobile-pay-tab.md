# 14. The Pay tab

The look of the phone app's Pay tab, drawn in `apps/mobile/src/features/pay/screens/pay-screen.tsx`. What its tiles open is [17. Buy Credits and Pay Bill on the phone](../mobile-app/buy-and-pay-screens.md).

- **The ground is grey** (`colors.page`). The header band (wordmark and the Tickets pill) stays white, with a hairline under it.
- **One colour per action:** Buy Credits green (`colors.prepay`, ink words, a black circle behind its %), Pay Bill black (`colors.payBill`, white words, a white circle behind its black QR), two squares side by side. The Pay button on a place row wears the same black. With the `bids` flag on a third, **Bid Credits** (`colors.bid`), joins them, the three a little taller than wide with a smaller circle ([Bid Credits on the phone](../bids/mobile-app.md)).
- **One white box for every section.** Pending Tickets (only with an open bill or a live bid), Payment Method and Credits wear the same box: white, a 1pt border, corners `radius["2xl"]`, the title in bold over a hairline, then the rows 8 in and 8 apart. "Credits" stays English in every language, as the glossary keeps product names.
- **One row design.** Each row is a bordered box, corners `radius.xl`, at least 56 tall: a 48×32 grey chip with an icon, the words, and a grey arrow. "Add payment method" and "Add loyalty card" both show a + chip. Credits ends with Add loyalty card, also its only row with no cards; its explainer (how a card adds itself) ends in Find a place. A Loyalty Card row keeps the place photo, name, balance and pending line, with its black Send Gift box beside it.
- **The boxes fit their rows:** no empty white under the last row; the whole page scrolls when there are many cards.
