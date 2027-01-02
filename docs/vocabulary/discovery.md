# Discovery

The words for how a guest finds a place. Discovery is built from five parts, each with one word: **sources** fetch candidates, **gates** keep or drop them, **signals** score them, a **factor** multiplies the score, and a **pipeline** runs them for one kind of question. A **view** is the screen that shows a pipeline's answer. The model, the formulas and the admin page are in [Discovery](../discovery/README.md); its facts are declared once in `_shared/discovery/discovery-surface.ts`, which a test checks against the code.

## The parts

- **source** — a callable retrieval unit with declared output fields. Four: **Google Autocomplete · Google Text Search · Mesita Places Search · Mesita Social Search**. Mesita Social Search is declared and not wired: nothing retrieves events yet. Mesita Places Search never searches by name. Perplexity is not a source.
- **pipeline** — runs sources, gates and signals for one kind of question. Four (`DISCOVERY_PIPELINE_KEYS`): **Name** (a place by its name: the search bar, Chat; [Search](../search/README.md)) · **Map** (Mesita places inside the visible map: the Search tab; [Map](../map/README.md)) · **Catalog** (every Mesita place ranked for the guest's location: Home) · **Deep** (a request in the guest's own words, for Chat; [Chat agent](../chat-agent/README.md)).
- **view** — a screen showing a pipeline's answer: the Search tab shows Map, Home shows Catalog. **Liked** is a collection, not a pipeline.
- **signal** — a continuous score. Three (`_shared/discovery/pipeline-signals.ts`): **Description** (the request's embedding against the place's summary embedding; Deep) · **Proximity** (closer scores higher; Map and Catalog) · **Google** (key `popularity`: stars, review count and review growth, times a Foursquare boost).
- **gate** — a yes-or-no check. Two: **Family** (the place is in a requested family) · **Radius** (the place is inside the visible map). A place a gate closes is dropped, never ranked at zero; the Catalog has no radius, so a far place is lowered, never cut.
- **factor** — a multiplier on the score: it orders, never excludes. One: **Premier**, the feed's Premier number for a Premier place (`premierFactorOf` in `_shared/premier/boost.ts`), read only by Premier slots.
- **feed** — one list a guest sees and its row of eleven numbers on Admin › Discovery: **Proximity · Map · City · Credits · Pay** ([The feed table](../discovery/lanes-and-feeds.md)).
- **Premier slot** — the spot after every few places of a feed that a Premier place can win; a Premier place there counts as an ad. Never Organic, Inorganic or lane.
- The feeds' numbers are live settings on Admin › Discovery; they are not copied here.

## Premier

- **Premier** — a place's paid plan, the one paid mark on a place, always labelled **Premier** (`PREMIER_TAG`, `packages/place-profile/src/premier.ts`). A place's plan is **Free** or **Premier** (MESITA-6696); Premier **shows up higher**: that is all a reader is told, never a multiplier. Max (shows up highest) is retired: no door sells it, and a place keeps the Max days it bought until they run out. Premier only changes the order places show in; it is paid visibility, never a verification. Stored as `places.premier_tier` (1 Premier, 2 the retired Max), read on the wire as `boost_tier`. [Premier](../premier/README.md).
- **Upgrade** — the phone app's page that sells a place Premier (`/place/<id>/upgrade`), through `consumer-premier-upgrade-start`, which says whether the next step is the tier or a claim. Mesita Business sells it on its **Premier** page.
- **Pro** — Premier's old name (tier 1); Pro became Premier (MESITA-6694) and no screen names it. Stored names keep it (`premier_pro_cents`). Never the guest's Plan.

## Home and Search

- **Home** — the Catalog view. Two **lenses**: **Nearby** (the default: ranked by distance and popularity) · **Popular** (ranked by popularity alone); Home shows one list today, with no bar ([One Home list](../discovery/one-home-list.md)). A row of families under the lenses filters the lens's pool and never re-ranks it.
- **row card** — a place in a list: a **Mesita card**, or a **Google card** (no photo; it draws its family emoji). Never "carousel".
- **Memo** — the guest's name for Chat, the agent ([Agents](agents.md)). The black button beside the search bar that opens it, on the phone and on mesita.ai, is hidden today ([Chat agent](../chat-agent/README.md)).
- **location** — the point Map and Catalog search from: **Current location** (the device), a city from the fixed list, or the map's cross. It is kept on the device; no client saves pins. In the search bar a Location is also the second kind of result: a city or region from Google Autocomplete, with a location icon, never a place. Distinct from **city / zone**, the Google fields stored on a place (locality, neighborhood).
- **like** — the guest's heart on a place. The button reads **Like** / **Liked**; the collection reads **Liked**. Routes and code keep `saved` / `favorites`. Never "Save" for the heart.
- **summary** — the short machine-facing text the summary embedding reads (`place_enrichment.embedding_source_text` → `embedding`). Not the Presentation.

## The taxonomy

- **category** — a Google category on a place. A place has several.
- **tag** — a descriptive word on a place. A place has many.
- **family** — one of the twenty-five guest groups, each one word: Restaurants, Coffee, Bar · Breakfast, Brunch, Dinner · Quick, Tacos, Seafood, Asian, European, Fancy, Steak, Japanese, American, Healthy, Italian, Sushi, Pizza, Burgers, Arabic, Dessert · Club, Fun, Casino (`CATALOG_FAMILIES`). A place has up to 7, inferred when it is described; families overlap on purpose. A slug stays when its label changes (`quick_bite` reads Quick, `sweet` Dessert, `drinks` Bar, `night_out` Club). **Undefined** is the leftover and is not a row; a place in no family reaches no guest surface. [Families](../families/README.md).
- **engine** — only in file names (`map-engine.ts`). For a part of Discovery say source, pipeline, signal, gate or factor.
