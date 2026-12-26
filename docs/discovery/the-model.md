# The model

Discovery is built from five kinds of part: four **sources**, four **pipelines**, three **signals**, two **gates** and one **factor**. This page defines each part and says which pipeline uses which. The parts are declared in code (`_shared/discovery/discovery-surface.ts`), and `discovery-surface.test.ts` checks that file against the call sites, so it cannot describe an engine that does not exist. Nothing else reads it: the admin console's explanations are its own text (`filters-config/faqs.tsx`).

## The five words

- **Source**: something Discovery can call to get candidate places, with the fields it returns (Place ID, name, coordinates, rating and so on).
- **Pipeline**: the recipe for one kind of question. It calls sources, applies gates, and orders with signals.
- **Signal**: a continuous score for a place (how close, how popular, how well its description fits).
- **Gate**: a yes-or-no eligibility check, 1 or 0. A gate decides who is a candidate; it never orders.
- **Factor**: a multiplier on the score. It orders and never excludes. There is one: Premier, read only by Premier slots.

Gates and signals stay separate on purpose: when a place is missing, a gate explains why it is out; when it is low, a signal explains why.

Which source can feed which signal is **derived** from the fields each source declares (`sourcesFeedingSignal`), never kept in a second table. Autocomplete returns no coordinates, so it can never feed Proximity. A source whose rows a pipeline keeps in their own order (`keepsOrder`) feeds no signal: Name keeps Google's order, so Name has no signal.

## Sources

- **Google Autocomplete**: Google places, and Locations (cities, regions), while a name is typed. Returns Place ID, name and address.
- **Google Text Search**: Google places matching a typed query, with the listing facts: Place ID, name, address, coordinates, rating, review count, type and open now. The listing mask and parser live in `_shared/places/google-listing.ts`.
- **Mesita Places Search**: Mesita's own places, read by area or by meaning, never by name (Google's name is canonical). Returns the listing facts plus the description embedding, the About and the Premier tier.
- **Mesita Social Search**: events that places host. Not live: no engine retrieves events.

## Pipelines

| Pipeline | Question | Sources | Signals | Gates | Callers |
|---|---|---|---|---|---|
| **Name** | Find this place by its name | Autocomplete, Text Search | none (Google's order) | none | the guest Search bar, Business › Places, the Chat Agent |
| **Map** | Which places are on my screen | Mesita Places | Google | Family, Radius | the Search tab (`consumer-places-list`) |
| **Catalog** | Rank every Mesita place for me | Mesita Places | Proximity, Google | Family | Home (`consumer-catalog-list`), the Chat Agent |
| **Deep** | A request in my own words | Mesita Places, Mesita Social | Description | none | the Chat Agent only |

- **Name** is [Search](../search/README.md).
- **Map** ranks every ready place inside the ring on screen; distance only screens, it never scores. See [Map](../map/README.md).
- **Catalog** ranks the whole Mesita catalog in one of two modes, Nearby or Popular, with no radius. See [The Home feed](home-feed.md).
- **Deep** is marked not live (`live: false`) because no guest reaches it today: its one caller is the Chat Agent, and Memo chat is hidden on the phone and on mesita.ai (`MEMO_OPEN` is false, MESITA-7217). The mark itself switches nothing off. Deep's controls are on Admin's Memo page (`/memo-config`). See [Chat agent](../chat-agent/README.md).

**Not pipelines.** Saved places are a saved collection, not a ranking. The **Chat Agent** sits above the pipelines: its model asks for a search, and the search calls Name, the Catalog score and Deep. It reaches a source itself only to turn a named area into a point (Google).

**Only Mesita places are ranked.** No pipeline calls Google Nearby Search. The Map and the Catalog read Mesita's ready places alone. Google is reached only by name: the Search bars and the Chat Agent's Name call.

## Gates

Both gates live in `_shared/discovery/area-score.ts` and are pushed down into the Mesita Places read, then checked again on the rows that come back.

- **Radius**: 1 when the place lies inside the radius around the point, else 0. The Map's radius is the ring on screen ([The Map](../map/the-map.md)); the Chat Agent's area read uses a fixed 15 km (`NO_SCREEN_RADIUS_KM`). The Catalog has no radius at all. A location is always a point, never an area: `AreaLocation` is a point or nothing. The guest never reads the word "radius".
- **Family** (`familyGate`): 1 when the place belongs to a requested family; 1 for every place when none is requested. A place with no known family is always 0, with or without a request, because a mechanic, a church or a hotel is not a Mesita place. A place's families are its stored `family_keys`.

## The twenty-five families

Families are the guest's words for kinds of place, and Discovery reads them in two ways: the Family gate (a chip narrows a feed) and the Chat Agent's search (the model picks families from the same list). The list and its order are `CATALOG_FAMILIES`: Restaurants, Coffee, Bar, Breakfast, Brunch, Dinner, Quick, Tacos, Seafood, Asian, European, Fancy, Steak, Japanese, American, Healthy, Italian, Sushi, Pizza, Burgers, Arabic, Dessert, Club, Fun, Casino. Some stored slugs differ from their labels (Bar is `drinks`, Quick `quick_bite`, Dessert `sweet`, Club `night_out`).

What sits in no family is not a Mesita place: gyms, courts, studios, salons, barbers, tattoo shops and public places nobody runs, such as parks and plazas (`NO_FAMILY_TYPES` in `_shared/places/catalog-families-excluded.ts`), the venues that are not a table (`RETIRED_RAIL_TYPES`, beside it), and every hotel, shop, office, service and transit type. How a place gets its families, and the family dictionary, is [Families](../families/README.md).

## Always-on rules

Each pipeline also carries rules that hold for every request and that no guest asks for. The admin shows them as **Always-on rules** in each pipeline's box.

- **Closed places never show**, anywhere (`general.requireActive`, on, with no admin control). A Mesita row must have the Google business state `OPERATIONAL`; a Google row must have Google's `businessStatus` `OPERATIONAL`. Unknown does not pass. Code: `_shared/discovery/discovery-general-gate.ts`. It is a filter: it excludes, it never demotes.
- **Map and Catalog**: a Mesita row must be ready (enriched) and active. There is no minimum of stars, reviews or popularity anywhere (MESITA-7415): a place with no Google numbers scores 0 and ranks last, but still shows.
- **Name**: a Google row must have a Google type from one of the twenty-five families (the type map, `primaryTypeClearsMapTypes` in `_shared/discovery/map-engine.ts`), and that is the only test: its stars and reviews never hide it or move it. See [Search](../search/README.md).
- **Deep**: only ready places with a summary embedding can be judged; the rest are left out, not ranked as a mismatch.

No pipeline has a reviews minimum, and the guest has no reviews filter.
