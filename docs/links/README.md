# Links

Every link Mesita shares, and what it does on a phone with the app and on one without. This page is the overview: for each link, what it is, who makes it, what the web shows and what the app does. The detail stays where it already lives: what mesita.ai draws at each address is [Guest web › Shared links](../guest-web/links.md), how the app reads an incoming address is [Mobile app › Routing](../mobile-app/routing.md#incoming-links).

## Topics

- [Link previews](previews.md): the card WhatsApp and iMessage show for each link.

## The rules every link follows

- **What is shared is always an `https://mesita.ai/…` address.** It works for anyone, on any phone or computer.
- **An https link opens the app only where the site and the app both say so.** The site says so: mesita.ai serves its two association files for a place, a gift and a ticket, and for Mesita Wallet the QR a place prints. The app says so only in its preview and production Android builds, for the paths in `APP_LINK_PATHS` (`apps/mobile/shared/app-config.js`: a place, a gift and a ticket), and a build knows only the paths it was made with. The iPhone app says nothing yet, because that takes one build Pato signs in to Apple for ([Routing](../mobile-app/routing.md#incoming-links)); until then an https link on an iPhone opens the web. A phone checks the files when the app is installed or updated.
- **The way into the app is `mesita://`.** Each page on mesita.ai that the app can also show carries one line, "Have the app? Open it there": the same path as a `mesita://` link (`guestAppLink` in `apps/web-landing/src/lib/app-return.ts`). A phone with the app opens it there; a phone without it does nothing, which is why the page never leaves by itself.
- **Nothing follows a guest through the store.** There is no deferred deep link. Someone who installs the app from a link's page opens the link again afterwards.
- **The web is browse-only.** On mesita.ai a visitor can look at places, search the map and add a place. Taking a gift, reserving, buying or bidding credits, paying a bill, tickets and Me are the app's.
- **A link never acts.** In the app every address passes through one file (`src/app/+native-intent.tsx`, `readLink` in `features/auth/links.ts`). It opens a screen and may fill a form; only a tap sends, takes or pays.
- **Signed out, the app shows sign-in first.** It remembers the link and returns to it after ([Who may open what](../mobile-app/route-access.md)).
- **With the guest web switched off,** every guest address answers a plain "Open Mesita" page with the same `mesita://` link, so a shared link keeps working ([the switch](../guest-web/overview.md#the-switch-guest_web)).

## At a glance

| Link | Who makes it | On the web | In the app |
| --- | --- | --- | --- |
| Gift, `mesita.ai/g/<key>` | Mesita, when a guest sends credit | The gift card, read-only, and Get the app | The gift, and **Take** |
| Guarantor, `mesita.ai/guarantor/<key>` | A place's owner, in Payments | Who asks, the text to sign, and Get the app | Me › Guarantor, where they sign, and where they read and pay the debt if the account ends ([The guarantor](../credit-lines/the-guarantor.md)) |
| Place, `mesita.ai/place/<slug>` | Share on any place card or place screen | The place's page, read-only | The place screen |
| A place's printed QR, `mesita.ai/w/<place id>` | Business › Partner › QR | The place, a link to its page, and Mesita Wallet ([detail](../guest-web/links.md#a-places-printed-qr-wplace-id)) | Mesita Wallet's Add this card; the scanner in both guest apps |
| Reservation, `/me/reservations`, `/reservation/<id>` | The calendar feed; old web links | "This link opens in the Mesita app." | Me › Reservations, or that reservation |
| Table QR, `/pay/place/<id>`, `/pay/bill/<id>` | Old printed codes | "This link opens in the Mesita app." | Pay Bill, on that place or bill |
| Mesita itself, `mesita.ai/` | Me › Settings › Share Mesita | The Guide: the map and search | Not an app address |

## A gift

A gift is **only a link**. Mesita makes it by itself the moment a guest sends credit: `mesita.ai/g/` and six random letters and digits (`mintGiftToken`). There is no gift code to type and no field anywhere to type one, because the link is money for whoever opens it first: it is a secret, not a name. The sender shares it from the Send screen or from the gift's ticket, as "A {amount} gift card for {place} on Mesita: {link}".

- **Without the app.** mesita.ai shows the gift card: the place, the amount, who sent it and its status (Sent, Received or Taken back). An open gift has one button, **Get the app to take it**, and the line "After installing, open this link again." The friend installs, signs in and opens the same link again.
- **With the app.** An Android build whose paths include `/g/` opens the link straight on the gift (`/pay/gift/<key>`), where **Take** moves the credit to the friend. On an iPhone, and on an older Android build, the link opens that web page first, and one tap on "Have the app? Open it there" opens the app on the gift (`mesita://g/<key>`).
- **On the web a gift can only be looked at.** It is never taken there.

The key, its storage, the wrong-key cap and the previews are [Gift links](../gifts/gift-links.md); the web page's states are [Guest web › A gift](../guest-web/links.md#a-gift-gtoken).

## Share

There is one Share: a tap opens the phone's own share sheet, with a line and a link. It has no page of its own, no code to type and no reward.

**Mesita itself.** Me › Settings › **Share Mesita** sends a line and `https://mesita.ai/`, the site's front door. It names nobody and counts nothing.

**A place.** Share on a place card (Home, Me › Saved, a person's page) or on the place screen sends the place's name and `https://mesita.ai/place/<slug>?s=<share code>` (`shareUrl`, `useSharePlace`). The `?s=` is the sharer's own code, so the opens and the new guests a link brings are counted.

- **On the web** it is the place's own page, read-only. Like, Reserve and Buy Credits open a Get the app window ([A place on the web](../guest-web/place.md)).
- **In the app** it is the place screen. An Android build opens it straight from the https link; an iPhone opens the web page first, until the iOS build that declares the domain.

## A reservation

The app shares no link to a reservation. Two addresses still lead to one: the calendar feed's events link to `mesita.ai/me/reservations`, and the old web's `/reservation/<id>`. On the web both are the app-only page: "This link opens in the Mesita app.", the `mesita://` line and Get the app. In the app the first opens Me › Tickets on Reservations and the second that reservation. A reservation is never made, changed or cancelled on the web.

## A table's QR

Paying is waiter-led: the guest shows a QR on their own phone and the waiter scans it with any phone ([Pay bill](../pay-bill/README.md)). Places print no code. The old printed codes, `/pay/place/<id>` and `/pay/bill/<id>`, still work: the web shows the app-only page, and the app opens Pay Bill for that place or bill.

Two links belong to the staff's side and never open the guest app: the guest's Pay Bill QR, `service.mesita.ai/pay/<token>` ([The waiter's key](../pay-bill/the-waiters-side.md)), and their Rewards card, `service.mesita.ai/card/<code>` ([The staff's scan](../rewards/staff-scan.md)). Any phone's camera opens them.

## The rest

- **The app's own pages.** `/me/…`, `/pay/…`, `/wallet/…`, `/reserve`, `/reservations` and `/saved` on mesita.ai are the same app-only page. Old web addresses are rewritten to today's screens in the app ([Routing](../mobile-app/routing.md#incoming-links)).
- **Back from Stripe.** A hosted checkout returns to `mesita.ai/app/return?to=<app path>`, which sends the phone back into the app ([Guest web › /app/return](../guest-web/links.md#appreturn)).
- **Business links.** A `business.mesita.ai` address opens in the browser from Mesita, and as its own page in Mesita Business, whose scheme is `mesita-business://` ([Two apps](../mobile-app/two-apps.md)).
- **Link cards.** The picture and words a chat shows for each link are [Link previews](previews.md).
