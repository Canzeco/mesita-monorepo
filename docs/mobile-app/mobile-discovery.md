# Mobile Discovery

Where a guest finds a new place, on the web and on the phone, and which app has it. In one line: **Mesita Guide and Mesita have Discovery; Mesita Wallet has none.**

## What each one is for

| | Mesita Guide (mesita.ai) | Mesita (the phone, app.mesita.ai) | Mesita Wallet (the phone) |
| --- | --- | --- | --- |
| For | Finding a place, reading about it, adding one | Finding a place, and prepaying there | Holding credits, buying more, paying the bill |
| Sign-in | None, ever | Always; signed out it shows only sign-in | Always |
| Places it shows | Every Mesita place, on a map | Every place, and the guest's own cards | Only the guest's own places |
| Money | Only the price of adding a place, and Premier | Credits, bills and gifts (bids are [switched off](../bids/launching-bids.md)) | Credits, bills and gifts |

All three talk to the same backend, so a place, its photos and its hours are the same everywhere, and a guest's account and credits are the same in both apps. An owner signs in at business.mesita.ai, which is another site.

## In Mesita

The bar is **Guide · Search · Pay · Wallet · Me**, on the phone and in a browser (Pato, 2026-12-30, MESITA-8174):

| Tab | What it does |
| --- | --- |
| **Guide** | The list of places, Places and Social, the families and the location. It answers `/`, and its icon is Mesita's mark. The code and other Docs call it Home |
| **Search** | The map, the search bar and the places on it |
| **Pay** | Pay Bill's list of every place, and an open bill over it ([The Pay tab](../pay-bill/mobile-pay-tab.md)) |
| **Wallet** | Buy Credits, Pay Bill, the guest's cards and Add card: the same page as Mesita Wallet's ([The Wallet](wallet-buy-pay.md#the-wallet)) |
| **Me** | The profile, liked places, reservations, tickets, notifications and settings |

How Home and Search work is [Home, Search and the place cards](home-search-cards.md). From a place's card or page a person reserves, likes, shares, buys credits or bids. A place's card in Wallet has View place, and Reservations with none offers Find a place.

## In Mesita Wallet

There is no Home, Search, place page, Social, Liked, Add a place or list of places, and no way to one: not from a tab, a link, a notice or a button (`discovery` in `shared/src/lib/app-features.ts`, [The phone apps](two-apps.md#mesita-wallet)). A place's name leads to the guest's card there (`placePath`), and no push names a place that is not theirs. Its Notifications page hides bids and team notices, but does not check whose place a notice is about. A reservation that is over at a place that is no longer theirs shows no link and no Book again.

A place enters the Wallet when the guest scans its QR, opens its link and adds it, buys or receives credits there, pays a bill there, or has a reservation under way ([a guest's own places](../functions/my-places.md)). With none yet, Wallet, Buy and Pay each show one thing: **Scan QR**.

## From the web to an app

1. A person finds a place on mesita.ai/discover, or opens a link a friend sent.
2. A button that needs an account says so: Reserve and Like offer the app, and Prepay opens that place's vouchers at app.mesita.ai ([The frame](../guest-web/frame.md#the-app-modals)).
3. The app's QR, and every Get the app, is **mesita.ai/consumer-app**. It never changes. On a phone it goes to that phone's store once the app's store address is set; until then, and on a computer, it opens About Mesita.

**A link when Mesita is installed.** On Android a link to a place, a gift or a ticket opens the app; on an iPhone it opens the web for now ([Routing](routing.md#incoming-links)). In the app a link opens its real screen, and Back goes to Home or to the page they were on. An address of an older build, `/buy` or a Buy Credits list among them, opens the page that does its job today.

The web cannot tell the app which place a person was reading before they installed, so after installing they open the link again.
