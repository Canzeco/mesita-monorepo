# The phone's Pay tab

The Pay tab is where a guest starts every money action in the phone app: Buy Credits, Pay Bill and, with the `bids` flag, Bid Credits. It also shows what is in flight (an open bill, a live bid), the guest's cards and their credit at each place. This page is the tab's look; what each tile opens, including Pay Bill's QR screen, is [Mobile app › the money screens](../mobile-app/buy-and-pay-screens.md). The tab is drawn in `apps/mobile/src/features/pay/screens/pay-screen.tsx`; signed out, it shows a sign-in line.

The look is the Pay canvas Pato approved on 2026-12-11 (MESITA-6779). One color means one action everywhere: **rose** is Pay Bill, **mint** is Buy Credits, **sky** is Bid Credits. The page has no header; it is white from the status bar down (E2, MESITA-6985), and everything scrolls together. Top to bottom:

- **Method and Tickets**, two light grey half tiles: the way a purchase pays now ("Visa •• 4242", or "Add method"), which opens Me › Method; and "See all", which opens Me › Tickets.
- **The live bid**, only while one is live: a white row with the time left and "Bonus now 38%", ticking. It opens the live bid.
- **Pay Bill**, one wide rose tile with wine words: a wine circle with a white QR, the name, "Cash, card, or credits". With an open bill the same tile reads **See your bill**, the place, the amount and the bill's state, and opens its QR screen. It reads the open bill again while the tab is in front.
- **Buy Credits** (mint, dark green words and % circle, "Prepay to get a bonus") and, with the `bids` flag, **Bid Credits** (sky, dark blue words and gavel circle) side by side (K7, MESITA-6983). Without the flag Buy Credits fills the row ([Bid Credits on the phone](../bids/mobile-app.md)).
- **My Credits**, one light grey box, its title led by a wallet mark, with a row per place where the guest holds credit: photo, name, the amount ready now, and a green pill with the next bonus and its clock ("+MX$100 in 2:41"). The row opens the place's credits page; the black round button at its end is Send Gift. The last row, **Buy Credits · At another place**, opens the Buy Credits list. With no credit the box shows the wallet mark and says how to get some.

"Credits", "Pay Bill" and "Tickets" stay English in every language, as the glossary keeps product names.
