# Guest web

**mesita.ai is a shop window, not an app.** It is `apps/web-landing`, one Next.js project on Vercel, and it lets anyone with a browser look at Mesita's places without an account: a map of places with a side list, a place's full profile, the page that pitches Mesita to restaurants, and the pages that shared links land on. A visitor never signs in. Everything that needs a person (liking, reserving, buying discount credits, paying, gifting, referrals) happens in the phone app ([Mobile app](../mobile-app/README.md)), so every such button opens a "get the app" modal or the `/app` page instead. The one exception is **Add a place**: a restaurant can be added on `/add` and paid for on Stripe Checkout with no account, and claimed later from Mesita Business.

The main screen is **Discover**, at `/`: a Google map of the places around a city, a search field that filters what the map loaded, and the places themselves (a column of cards beside the map on a wide screen, a swipeable carousel over the map on a phone). Tapping a card opens **the place** as a modal over the map, at its own address `/place/<slug>`, which is also the address the phone's Share sends. Around that sit a white **top menu** (Mesita, Discover, Add, Consumer App, Business App; Referrals sits inside Add) from tablet width up, and a bottom bar (Discover · Add · Referrals · Get App) on a phone. All guest pages are behind one server switch, `GUEST_WEB`; with it off, mesita.ai answers the old "Open Mesita" pages.

Key words: **Discover** (the map screen), **the frame** (top menu, bottom bar, white bands, modals), **the anonymous gate** (the shared table that says which server calls a visitor may make), **open in app** (what every action does), **the switch** (`GUEST_WEB`). The web reads only through Edge Functions with the publishable key, and writes nothing but two anonymous counters and two checkouts with no sign-in: Add a place's and a place's Premier. The look follows the phone app; the colours and type are [Design](../design/README.md).

## Topics

- [What the guest web is and how it is wired](overview.md)
- [The frame: menus, bands and modals](frame.md)
- [Discover](discover.md)
- [A place on the web](place.md)
- [Add a place on the web](add-a-place.md)
- [The Consumers and Referrals pages, Mesita Business and the legal pages](app-and-business.md)
- [Shared links on the web](links.md)
- [Search engines](seo.md)

**One verb.** Making a place Mesita does not list yet is **Add** everywhere a guest looks, on mesita.ai and the phone app (Agregar, Adicionar): the menu, titles, buttons, rows, Search, the dialog, Referrals and `/pricing`; Claim stays Claim. It said Create until MESITA-6890 (Pato, 2026-12-13: "the word add is cleaner"; Add over Generate, because the place is real). Admin keeps **Create** · Enrich · Update, the operator's pipeline words ([Creation](../creation/README.md)); the code keeps its `create` names (the `create` tab id, `CreatePage`, `place_create_cents`).
