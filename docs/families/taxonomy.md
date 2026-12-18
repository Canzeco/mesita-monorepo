# Vocabularies and Mesita tags

Every word Mesita uses to describe a place comes from a closed list stored in a database table, never from a TypeScript enum or free text. There are three lists: Google categories, Mesita Families and Mesita tags. Each is read live by every app, a trigger refuses a value that is not in its table, and the Enricher may only pick values that already exist. Changing a list is a migration, never a console edit.

## The three lists

| Vocabulary | Table | On the place | Who writes it |
|---|---|---|---|
| Google categories | `catalog_membership` (the allow-list) | `place_google.google_types`, the first shown as `places.category` | Google, through a trigger; nobody edits |
| Mesita Families | `place_families` (25 rows plus Undefined) | `places.family_keys`, up to 7 | the Description step; the place's team or staff may correct |
| Mesita tags | `place_tags` | `places.tags`, up to 20 | the Description step; the place's team or staff may correct |

The triggers that hold them (`places_taxonomy` and `place_google_taxonomy`, `20261203070000_places_split.sql`) refuse an unknown category, an unknown tag, an unknown family, Undefined inside a list, or an eighth family. An empty family list is stored as null, which reads as Undefined.

The table `place_categories` survives with a single `undefined` row, the fallback category of a place with no allowed Google type. There are no Mesita categories, and no Edge Function reads that table.

Google categories are explained in [Google categories](google-categories.md) and families in [Mesita Families](mesita-families.md). The rest of this page is tags.

## Mesita tags

A tag is a fine fact about a place that is not a mood a guest browses by: outdoor seating, live music, pet friendly. The catalog is `public.place_tags`; each row has a `slug`, English and Spanish labels and a facet (the group it belongs to). Settings › Places › Categories › Mesita Tags lists the whole catalog grouped by facet, read-only. The facet display labels and emoji are code (`TAG_FACETS` in `_shared/places/tags.ts`).

**How a place gets them.** The Description step picks up to the stage's limit from the live catalog, on Create's door and on every Enrich (`pickVocabularyTags`). Twenty is the hard cap (`ENRICH_FIELD_LIMITS.tagsPerPlace`). Google's own atmosphere facts that were true (`place_google.google_tags`) stay stored and feed the tag prompt as evidence.

**Editing.** Tags are editable on Profile › Basics. A saved non-empty list is operator-owned, so every Enrich keeps it until **Reset**; saving an empty list marks nothing, and the next Enrich may refill it ([who writes each field](../places/profile-spec.md)).

**What a guest sees.** The guest's Tags box on the place screen shows the Mesita tags in catalog order with their English label. A place with no Mesita tags falls back to Google's atmosphere chips (`packages/place-profile/src/lib/google-atmosphere.ts`); a place with neither has no Tags box.

**Languages.** `slug` is the stable identity and the future translation key. `label_en` is the default display. `label_es` appears only in the Business tag picker when the console speaks Spanish; guest chips always read `label_en`. Admin may show both.

**Where the catalog travels.** The tag catalog, the family options and the field limits ride on the profile read (`business-place-get`), so the browser never joins slugs to labels itself. `business-place-update` answers with the stored families named after a save.
