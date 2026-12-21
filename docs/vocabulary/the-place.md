# The place

A **place** is one entity: the restaurant, café or bar, whole. Everything else hangs on it, and there is no venue or project beside it. A place is owned by a person and has its own team; nothing groups an owner's places (MESITA-7554; [Organizations](../future/organizations.md) is an idea for later). The data model and who edits each field are in [Places](../places/README.md).

- **place** — the restaurant, whole: the page a guest reads, the row an operator opens. Guests see its name, never a category noun. The Stripe account, the Premier plan, the Commerce account, the balance limit and the credit ledger all hang on the place; an owner with several places holds several places.
- **the place's tables** — five, strictly one-to-one on one UUID:
  - `places` — the place's own row: its lifecycle `status` (`building` · `active` · `paused` · `archived`; a new place is `building` until its first build ends, Disable writes `paused`, Delete writes `archived`), its `content_status` (`generating` · `ready` · `failed`), Google's `business_status`, and Mesita's words about it (name, hours, channels, photos, categories, tags, families, Presentation). The Edge Functions' JSON keeps the older field names `state` and `content_state`.
  - `place_google` (what Google says) · `place_foursquare` (what Foursquare says) · `place_enrichment` (what the Enricher measured: the embedding, `enriched_at`, the found flags) · `place_settings` (the owner's switches, and Mesita's overrides above them).
  - The functions write a place through one door, `_shared/places/place-doc.ts`, and read it through one reader, `_shared/places/place-read.ts`. Row level security on each table is the privacy boundary. **Clients never write a place.**
- **Transfer** — an owner gives one place to another person by email, who accepts; every seat there ends and the new owner brings no team. Not "move". Mesita staff **hand over** a place to a member of its team ([Managers](../managers/joining-and-handing-over.md)).
- **Remove** — an owner takes a place out of Mesita Business; while guests hold credit there it is **Closing**. Not "take out". Remove is not Delete, which is Mesita staff archiving the place.
- **profile** — the place's public face: what the reader answers, the **Profile** module an owner claims and edits, and the first page of a place in Mesita Business. The guest never reads the word.
- **Overview** — the place screen's first tab.
- **Presentation** — the heading over the narrative about the place (`places.description`), and the Enricher's word for that text. Every word once: place = the page · Overview = the tab · Presentation = the heading.
- **name** — `places.name` is Google's name, copied by trigger, and only Create writes it. Google's name finds a place; it is also what the guest reads ([Creation](../creation/README.md)).
- **project · unit** — not entities. "project" survives only in old identifiers; never add a `*-project` function or a `projectId` wire key. "unit" is gone.

## The placeId trap

`placeId` is two wires. On create (`admin-place-create`) it is a Google Place ID. Everywhere `readPlaceIdAlias` (`_shared/core/http.ts`) reads it, it is the Mesita row UUID, and an older body may still send it as `projectId`. Never run a create body through `readPlaceIdAlias`.
