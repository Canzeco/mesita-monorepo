# For Consumers: four rows and Mesita Mini

`/consumer-app` pitches one product and names two apps (Pato, 2026-12-26, MESITA-8066: "show both"). The page's frame, photo, rows and store buttons are [The Consumers, Referrals and Business pages](app-and-business.md); this page holds what the second app changed. The code is `consumer` in `components/guest/AppListing.tsx`; the words are `guest.apps.listing.*`.

## Four rows on one screen

Consumers has four points, in this order: Discovery, Discounts, Rewards, Reservations. The page still never scrolls, so:

- **A phone** prints each point's `short` line, one line of at most 40 characters ("Restaurants, cafés and bars near you."; "Buy ahead, get up to 10% more to spend."; "A stamp for every visit."; "Our AI calls the place and books it."), in tighter rows, and tighter still under 700px tall. Business keeps `line`, and so do the dialogs and For Investors that read `line`.
- **From `md`** the rows are tighter, the headline stays 44px in a window under 800px tall, and the QR is 58px.
- **The QR** is captioned "Scan to download Mesita" (`scanMesita`), so it is never read as a place's QR.

Rendered from the real component with the built CSS, the page shows no scroll at 375 × 667, 390 × 844, 768 × 1024 and 1280 × 720, in English and Spanish.

## The Mesita Mini row

Under the store buttons, one grey row (`guest.apps.listing.mini.*`): "Mesita Mini", a white **Not available yet** capsule, and one sentence. On a phone: "One place's own app. Opens from the QR at that place.". From `md`: "Discounts, Rewards and Reservations at one place. Opens from the QR at that place.".

- **It is text, never a button.** This page reads no place, so it has nothing to open; a guest gets Mini from the QR at a place ([Mesita Mini](../future/mesita-mini.md)).
- **One pitch, never two halves.** The two apps share three of the four points, so the page says them once. Two halves repeated them, set two headlines against each other and did not fit one screen.
- **One headline.** "Discover more and pay less." leads. Mini's own line, "Enjoy more and pay less.", leads the place's Mini page and is not printed here.
- **No "Mesita only" mark on Discovery.** It would read as a second capsule, as if Discovery were not built.
- **No "nothing to download".** Whether Mini is a web page or a store app is still open.
- **Read at a desk.** Once the stores have addresses, a phone that opens `/consumer-app` is sent to its store and never sees the page.

When Mini opens, the capsule goes and the row stays text.
