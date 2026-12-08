# The Pay tab: grey ground, one white box (MESITA-6339, 2026-12-07)

**This wins over every older line about the look of the phone app's Pay tab.** Pato, with a screenshot of the tab: "loyalty card and payment method must be same box design / check last web consumer design / buy credits green / pay bill blue / background body gray / payment method white / loyalty cards white". The design is the last web guest Pay page (`PayPage.tsx` before MESITA-6289, its MESITA-6257 and MESITA-6212 lines), drawn in `apps/mobile-consumer/src/features/pay/screens/pay-screen.tsx`.

- **The ground is grey** (`colors.page`, the web's `--page`, #f2f2f2). The header band (wordmark and the Tickets pill) stays white, with a hairline under it.
- **The tiles keep their colours:** Buy Credits green (`colors.prepay`), Pay Bill blue (`colors.payBill`), two squares side by side.
- **One white box for every section.** Pending Tickets (only with an open bill), Payment Method and Loyalty Cards wear the same box, the web's `SECTION_CARD`: white, a 1pt border, corners 12 (`radius["2xl"]`), the title in bold over a hairline, then the rows 8 in and 8 apart. The black Loyalty Cards frame with its inner white panel is gone.
- **One row design.** Each row is a bordered box, corners 10 (`radius.xl`), at least 56 tall: a 48×32 grey chip with an icon, the words, and a grey arrow. "Add a payment method" and "Add Loyalty Card" both show a + chip; with no cards, "Find a place" (a search chip) opens the places list. A Loyalty Card row keeps the place photo, name, balance and pending line, with its black Send Gift box beside it.
- **The boxes fit their rows** (Pato picked "Fit its rows" over the web's box that ran to the bar): no empty white under the last row; the whole page scrolls when there are many cards.
