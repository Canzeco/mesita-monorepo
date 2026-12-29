# Four rows on the app pages, and Mesita Mini

`/consumer-app` pitches one product and names two apps (Pato, 2026-12-26, MESITA-8066: "show both"). The page's frame, photo, rows and store buttons are [The Consumers, Referrals and Business pages](app-and-business.md); this page holds what the second app changed. The code is `consumer` in `components/guest/AppListing.tsx`; the words are `guest.apps.listing.*`.

## Four rows on one screen

Consumers has four points, in this order: Discovery, Discounts, Rewards, Reservations. The page still never scrolls, so:

- **A phone** prints each point's `short` line, one line of at most 40 characters ("Restaurants, cafés and bars near you."; "Buy ahead, get up to 20% more to spend."; "A stamp for every visit."; "Our AI calls the place and books it."), in tighter rows, and tighter still under 700px tall. The dialogs keep `line`.
- **From `md`** the rows are tighter, the headline stays 44px in a window under 800px tall, and the QR is 58px.
- **The QR** is captioned "Scan to download Mesita" (`scanMesita`), so it is never read as a place's QR.

Rendered from the real component with the built CSS, the page shows no scroll at 375 × 667, 390 × 844, 768 × 1024 and 1280 × 720, in English and Spanish.

## For Businesses

`/business-portal` has four points too (MESITA-8070), the promise in order: "Get discovered, get regulars, and get prepaid." is Discovery, Rewards, Prepayments, and then Capital under its **Not available yet** capsule. It uses the same tight rows and the same 58px QR. A phone prints: "First, more customers find your place."; "Then regulars: a stamp for every visit."; "Then they pay you today, spend it later."; "Liquidity that comes with customers.". From `md` each `say` is one line at 1280px, so the page shows no scroll at the four sizes above, in both languages.

Under Prepayments stand the three vouchers as three small grey boxes: **Small** MX$200 +5%, **Medium** MX$500 +10%, **Big** MX$2,000 +20% (Pato, 2026-12-28, MESITA-8106). They show what a guest pays and the bonus on top, from the pinned twins in `src/lib/credit-terms.ts`; the names stay English in Spanish, and they are text, never buttons.

The page has no Mesita Mini row: a place has one product, Mesita Business, and it serves both guest apps by itself (Pato, 2026-12-26).

## The Mesita Mini row

Under the store buttons, one grey row (`guest.apps.listing.mini.*`): "Mesita Mini", a white **Not available yet** capsule, and one sentence. On a phone: "Only your places. Add one by scanning its QR.". From `md`: "Discounts, Rewards and Reservations at your places. Add one by scanning its QR.". Mini is one app holding the guest's own places, never one app a place.

- **It is text, never a button.** Mini is not built, so there is nothing to open; a guest adds a place to it from that place's QR ([Mesita Mini](../future/mesita-mini.md)).
- **One pitch, never two halves.** The two apps share three of the four points, so the page says them once. Two halves repeated them, set two headlines against each other and did not fit one screen.
- **One headline.** "Discover more and pay less." leads. Mini's own line, "Enjoy more and pay less.", is Mini's own and is not printed here.
- **No "Mesita only" mark on Discovery.** It would read as a second capsule, as if Discovery were not built.
- **No store button of its own** until Mini is in the stores.
- **Read at a desk.** Once the stores have addresses, a phone that opens `/consumer-app` is sent to its store and never sees the page.

When Mini opens, the capsule goes and the row stays text.
