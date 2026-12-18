# Atlas

**Atlas is the place profile: the record Mesita keeps for every place in the city, and the rules for who may write each part of it.** All places together form the **Citywide Catalog**, Mesita's own catalog of the city's restaurants, cafés, bars and venues. Every guest screen, the Business console, the admin console, Search, the Map and the agents read places from it. A place in the catalog is findable and bookable whether or not it has been enriched; the catalog is wide on purpose, and only a fraction of it is ever fully enriched.

**The mental model.** One place is one record split across five tables by who writes them: `places` (what Mesita, the owner or an operator says), `place_google` (what Google says), `place_foursquare` (what Foursquare says), `place_enrichment` (what the Enricher measured) and `place_settings` (the owner's switches). Every write goes through one door (`_shared/places/place-doc.ts`) and every read through one reader (`_shared/places/place-read.ts`). Each field has an owner. Google owns the facts (name, address, hours as published, price, rating, categories). The Enricher, a Render workflow, infers the Mesita words (Presentation, Mesita families, Mesita tags) and ranks the gallery. People correct between runs: an owner or operator edit either **pins** a field (hours, phone, links, address) or **marks** it operator-owned (Presentation, tags, families, gallery), and the next Enrich writes around it. A handful of fields are machine signals that nobody types.

**The main flow.** Create adds a place from a Google Place ID and builds its whole profile before guests see it ([Creation](../creation/README.md)); Rebuild runs that build again on places with no owner ([Enrichment](../enrichment/README.md)); Fast Update and Deep Update keep it current ([Updation](../updation/README.md)). People edit it in one place: the place's page in Mesita Business, which staff reach from Admin › Single Place. Its lifecycle is a set of independent facts (Building, Pulsing, Rebuilding, Built, Premier, Disabled, Deleted) plus `content_state`, the pipeline's own flag. How places are sorted into Google categories, Mesita families and tags is [Families](../families/README.md); who sees a place is [Discovery](../discovery/README.md). "Atlas" is also the name of the admin page Settings › Places › Categories (`/families`), which shows the vocabularies and the Description step's limits.

## Topics

- [What a profile carries and who writes it](profile-spec.md)
- [Field rules: menus, Presentation, reviews, the Google mark](field-rules.md)
- [The gallery and the profile picture](gallery-and-photos.md)
- [Where a profile is managed](profile-management.md)
- [The state of a place](place-states.md)
- [The data model](data-model.md)
