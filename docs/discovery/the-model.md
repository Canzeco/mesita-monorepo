# A. The model

- **Source**: a callable retrieval unit with declared output fields. **Pipeline**: orchestrates sources, gates and signals for one kind of question. **Signal**: a continuous score. **Gate**: a binary eligibility check, 0 or 1. **Factor**: a multiplier on the score; it orders, never excludes. Gates and signals stay separate, so a diagnosis can say WHY a place is out (a gate) apart from why it is low (a signal).
- **Not pipelines.** Saved is a saved collection. The **Chat Agent** sits above the pipelines: it reads the guest's intent and calls Name, the Catalog score and Deep, and never calls a source. There is no Provider abstraction.
- **Which source can feed which signal or gate is DERIVED** from the fields each source declares (`sourcesFeedingSignal`), never kept as a second map. Autocomplete gives no coordinates, so it can never feed Proximity. A source whose rows a pipeline keeps in their own order feeds no signal (`keepsOrder`): Name keeps Google's order and has no signal.
- **Only Mesita places are ranked.** No pipeline calls Google Nearby; the Map and the Catalog read Mesita's ready places alone. Google is reached only by name (the Search bar, admin Find, Chat's Name).

The model is code: `_shared/discovery/discovery-surface.ts`, with an admin twin (`apps/web-admin/src/app/(app)/filters-config/discovery-surface.ts`) that `discovery-surface.contract.test.ts` pins equal and `discovery-surface.test.ts` checks against the call sites. The signals and the one factor are [Signals and the Premier factor](signals.md).

## Sources (4)

- **Google Autocomplete**: Google places, and Locations (cities, regions), while a name is typed. Gives Place ID, name, address.
- **Google Text Search**: Google places matching a typed query, with the listing facts (Place ID, name, address, coordinates, rating, review count, family, open now).
- **Mesita Places Search**: Mesita's own places, queried by area or by meaning, never by name (Google's name is canonical). Gives Place ID, name, address, coordinates, rating, review count, family, the description (summary) embedding, the About, and the Premier tier (`places.premier_tier`).
- **Mesita Social Search**: events that places host. **Not wired**: no engine retrieves events yet.

The Google listing mask and parser the bar uses live in `_shared/places/google-listing.ts`.

## Pipelines (4)

- **Name**: resolve a place by its name. Sources: Autocomplete · Text Search. No signal, no gates. Callers: the guest's Search bar, admin Single Place › Find, Business › Places, the Chat Agent. [B. The Name pipeline](../search/name-pipeline.md).
- **Map** (the Search tab, `consumer-places-list`): places on the guest's screen. Source: Mesita Places. Ranked by its own Map Organic and Map Inorganic lanes, with no Proximity. Gates: Family · Radius (the screen radius). [The Map](../map/the-map.md).
- **Catalog** (Home's Places, `consumer-catalog-list`): every Mesita place, ranked in one of two modes, **Nearby** · **Popular**, each an organic lane plus an Inorganic lane (the ad slots); a chosen family narrows the mode. Source: Mesita Places. Gate: Family (no radius). [The Home feed](home-feed.md).
- **Deep**: open-ended, qualitative discovery in the guest's own words. Sources: Mesita Places · Mesita Social (not wired). Signal: Description. No gates. Caller: the Chat Agent. Marked `live: false`: no guest reaches Chat yet. [D. The Deep pipeline and the Chat Agent](../chat-agent/deep-pipeline-and-chat-agent.md).

Lanes, feeds and the one score they share: [Lanes and feeds](lanes-and-feeds.md) and [The score](the-score.md).

## Gates (2)

In `_shared/discovery/area-score.ts`:

- **Radius** (the Map, and Chat's read): 1 when the place lies inside the radius around the point, else 0. It decides who is a candidate and never scores. Pushed down into Mesita Places (the radius box), then re-checked. The Catalog has no radius. There is no area location: `AreaLocation` is a point or nothing, and `insideBounds` only tells whether the cross is on screen when measuring the screen radius. A saved location is a pin, never an area; `consumer-catalog-list` ignores a sent `bounds`. The guest never reads the word.
- **Family**: 1 when the place belongs to a requested family; 1 for every place when none is requested. A place with no known family (none, or only `undefined`) is always 0, with or without a family requested: a mechanic, a church or a hotel is not a Mesita place. A place's families are its stored `family_keys` (model-inferred at Enrich, editable on Single Place › Basics; [Atlas](../atlas/README.md) holds the dictionary). Pushed down into Mesita Places (`family_keys` overlap), then re-checked.

**The twenty-five families**, in this order: Restaurants, Coffee, Bar, Breakfast, Brunch, Dinner, Quick, Tacos, Seafood, Asian, European, Fancy, Steak, Japanese, American, Healthy, Italian, Sushi, Pizza, Burgers, Arabic, Dessert, Club, Fun, Casino (`CATALOG_FAMILY_FACTS`). Slugs stay where labels moved (Dessert `sweet`, Quick `quick_bite`, Bar `drinks`, Club `night_out`). Restaurants is a fact from the main Google category, added by code, never by the model. What sits in no family is the not-social rest (`NO_FAMILY_TYPES` in `_shared/places/catalog-families.ts`: gyms, fitness centres, courts, studios, salons, barbers, tattoo) and every hotel, shop, office, service and transit type. A Google place's families come from its `primaryType` and `types[]` (`placeFamilies`, `_shared/discovery/sourcing.ts`) when Create files it.

## Always-on rules, not gates

Each pipeline's `rules`, shown as **Always-on rules** in its admin box.

- **Everywhere**: closed places never show (`general.requireActive`, live on): `business_status = OPERATIONAL` on Mesita, Google's `businessStatus` on a Google row; unknown does not clear it (`_shared/discovery/discovery-general-gate.ts`).
- **The Google floor** (`name.popularityFloor`, Admin "Minimum Google" in the Guest Search bar group, 0–20, one decimal, in Google's units at the root `params.popularity.root`; default 2.7, 0 = off; 2.7 ≈ reviews × stars of 19, 4★ × 5, at the cube root) orders the guest search bar only. The Map, the Catalog and Chat hide nothing for its Google score: a place with no Google numbers scores 0 and ranks last. No reviews minimum on any pipeline; the guest has no reviews filter.
- **Name**: a Google row must have a Google type of one of the twenty-five families (hotels, shops and schools never show as places) and clear the hidden stored Google floors (`map.minRating`, `minReviews`, `minPopularity`: live 0, off; no box edits them).
- **Map and Catalog**: Mesita rows must be ready and active.
- **Deep**: only ready profiles with a summary vector can be judged.
