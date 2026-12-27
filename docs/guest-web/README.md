# Guest web

**mesita.ai is a shop window, not an app.** It is `apps/web-landing`, one Next.js project on Vercel, and it lets anyone with a browser look at Mesita's places without an account: a map of places with a side list, a place's full profile, the page that pitches Mesita to restaurants, and the pages that shared links land on. A visitor never signs in. Everything that needs a person (liking, reserving, buying discount credits, paying, gifting, referrals) happens in the phone app ([Mobile app](../mobile-app/README.md)), so every such button opens a "get the app" modal or the `/consumer-app` page instead. The one exception is **Add a place**: a restaurant can be added on `/add` and paid for on Stripe Checkout with no account, and claimed later from Mesita Business.

The main screen is **Discover**, at `/discover` (`/` sends there): a Google map of the places around a city, a search field that finds any place, on Mesita or not, and any address, and the places themselves (a column of cards beside the map on a wide screen, a swipeable carousel over the map on a phone). Tapping a card opens **the place** as a modal over the map, at its own address `/place/<slug>`, which is also the address the phone's Share sends. Around that sit a wine **top bar** (Mesita, then Discover, Add, Referrals, For Consumers, For Businesses, For Investors) on a wide window (1024px up), and a wine bottom bar (Discover · Add · Referrals · For Consumers · For Businesses) on anything narrower. All guest pages are behind one server switch, `GUEST_WEB`; with it off, mesita.ai answers the old "Open Mesita" pages.

Key words: **Discover** (the map screen), **the frame** (top bar, bottom bar, wine bands, modals), **the anonymous gate** (the shared table that says which server calls a visitor may make), **open in app** (what every action does), **the switch** (`GUEST_WEB`). The web reads only through Edge Functions with the publishable key, and writes nothing but two anonymous counters and two checkouts with no sign-in: Add a place's and a place's Premier. The look follows the phone app; the colours and type are [Design](../design/README.md).

## Topics

- [What the guest web is and how it is wired](overview.md)
- [The frame: menus, bands and modals](frame.md)
- [Discover](discover.md)
- [Discover's search bar](search-bar.md)
- [Memo on the web](memo.md)
- [A place on the web](place.md)
- [Add a place on the web](add-a-place.md)
- [The Consumers, Referrals and Business pages and the legal pages](app-and-business.md)
- [Four rows on the app pages, and Mesita Mini](consumer-two-apps.md)
- [For Investors and the thesis](investors.md)
- [Shared links on the web](links.md)
- [Search engines](seo.md)

**One verb.** Making a place Mesita does not list yet is **Add** everywhere a guest looks, on mesita.ai and the phone app (Agregar, Adicionar): the menu, titles, buttons, rows, Search, the dialog, Referrals and `/pricing`; Claim stays Claim. Admin keeps **Create** · Enrich · Update, the operator's pipeline words ([Creation](../creation/README.md)); the code keeps its `create` names (`CreatePage`, `place_create_cents`); the route table's ids match the addresses (`discover`, `add`, `referrals`, `consumerApp`, `businessPortal` in `routes.ts`).

## Hidden by Capabilities

The guest web has no sign-in, so it reads `capabilities` off `consumer-places-list` `place.capabilities` off `consumer-place-get` (`src/lib/capabilities.ts`), and, for a page that reads no place, `public-capabilities-get`, kept a minute (`src/lib/site-capabilities.ts`; [Capabilities](../admins/capabilities.md), MESITA-7700). **Reservations off:** no Reserve button on a row, a map card, Memo's card or a place. **Payments off:** no Buy Bonus button and no credits row. **Premier off:** no Premier pill or pin, no Upgrade row, `/place/<id>/upgrade` answers not found unless a payment is coming back to it, and Pricing says nothing of Premier. A link into the app that would start something hidden (`/reserve/…`, `/pay`, `/wallet`) answers not found; one about a bill, a receipt, a gift, a ticket or a table still opens the app (`src/lib/hidden-links.ts`). The pages that describe Mesita (About, For Businesses, Investors, Referrals, the terms) are not product screens and keep their words.
