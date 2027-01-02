# Retired

Dead parts of Discovery, one dated line each, so nobody rebuilds them. None of them exists in the code; the date is when it went.

- **Google Nearby Search as a source** (its type batteries, retries, budget and cell cache): 2026-10-27. Only Mesita places are ranked.
- **Mesita Name** (name embeddings, a Name signal, a `mesita` search mode): 2026-10-27. Google's name is canonical; a client that still sends `mesita` gets `deep`.
- **Territory** (a rectangle gate, saved areas, bounds fan-out): 2026-10-21.
- **Radius stops and fan-out circles** (20, 40 and 60 km, Google fill): 2026-10-22.
- **Reviews minimums** on any pipeline: 2026-10-22.
- **The weighted blend, the weights tables and the Swipe deck**: 2026-10-18. **The Catalog rails engine**: 2026-10-25.
- **The Search bar's family switches**: 2026-10-28.
- **Area as one pipeline** (source switches, Home's radius, the log Proximity curve): 2026-10-28. It split into Map and Catalog.
- **Selected** as a signal or factor, and **Boost, Spotlight, Official** as names: 2026-10-28. The one word is Premier.
- **Premier by backers' subscriptions** (`place_backings`, "Backed by N guests"): 2026-10-28.
- **A third Premier tier**: 2026-10-29. Premier is one plan; the second tier, Max, was deleted on 2027-01-02 (MESITA-8246).
- **Admin grants of Premier days**: 2026-11-14. Mesita gives no Premier.
- **The single Catalog score** (one Proximity curve for all, a stars weight, a rank-only shuffle): 2026-11-19. Replaced by lanes, then by the feed table.
- **Forty families**: 2026-11-23. Folded to twenty-five.
- **Home Family** (a family lane and the `family` rank mode): 2026-11-29. `rankMode: "family"` is a 400.
- **The Peak factor** in the score: 2026-11-30.
- **Place plans sold as Business-app subscriptions** (Free · Pro · Max billing in the Business app): 2026-12-02.
- **The Foursquare factor** as a stored per-lane number: 2026-12-06. The boost is 1 + raw^Foursquare exponent.
- **Organic and Inorganic lanes** (ten rows, `params.recipes` and `params.mix`, a Google Stars exponent and a Premier exponent per row): 2026-12-18. One row per feed, MESITA-7432.
- **The family filters** on Home, Search and the guest web, with the phone's Categories window: 2027-01-02 (MESITA-8271). The bar is All · Premier · Partners; families stay on each place. `familyKeys` still answers installed phone builds.
