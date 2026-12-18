# Description (step 7)

The step that owns the Mesita words, inferred on Create's door and on every Enrich (`_shared/enrich/synthesize-profile.ts` over `_shared/enrich/enrich-synthesis.ts`; the Enricher model, [models](channels-sources-models.md)). It grounds only on gathered material — the spine, the reviews, the Scout's read, the Instagram bio; never the website or the menu. Each field's stage limit is on Settings › Places › Categories › Limits ([where a profile is managed](../places/profile-management.md)).

- **Presentation** (`places.description`) — several paragraphs in English, aimed at three quarters of the stage's limit and never above 1,500 characters, shorter only when the sources cannot fill it, never padded. Stored text is capped at the limit by `capPresentation` (`_shared/discovery/presentation-cap.ts`), cut at a sentence.
- **Mesita tags** (`tags`) — up to the stage limit (20 at most) of `place_tags` slugs; a failed call keeps the stored tags, an empty list is written.
- **Mesita families** (`family_keys`) — up to the stage limit (seven at most) of the live `place_families` (Undefined excluded), validated by `_shared/places/families-infer.ts`. The prompt's FAMILY LIST gives each family but Restaurants as `slug — Label` with its meaning from `FAMILY_MEANINGS`; code adds Restaurants to every place whose main Google category is a restaurant. When the main Google category is not allowed the place stores none and reads Undefined. A reply with nothing usable keeps the stored list. Create writes them with the door's patch; Enrich writes them on `places` directly after the profile. The rules, the re-pick and the eval: [Families](../families/mesita-families.md).
- **Mesita zone** (`zone`) — the short local name of the neighbourhood ("Del Valle", "Zona Hotelera"), validated by `_shared/places/zone-infer.ts` (no digit, not the city, at most 40 characters; anything else keeps the stored zone). Google's neighbourhood seeds a new place and rides in as a hint (it can be a placeholder like "Sin Nombre 35"). Update never writes zone. The place header draws it after the category; the Location card shows it read-only.
- **No name.** The place name is Google's ([the profile spec](../places/profile-spec.md)); the Description step infers none.
- **Semantic Summary** (`embedding_source_text`) — the dense text the search index reads; step 8 embeds it.
- **Google categories are not this step's.** `google_types` and the shown `category` / `category_label` are derived by the taxonomy trigger from `google_source_types` ([Google categories](../families/google-categories.md)). Guests' attribute chips fall back to `google_tags`.
- **Operator-owned fields are skipped.** When `enrichment_sources.operator_fields` lists `name`, `description`, `tags` or `family_keys`, the writer leaves it, logs `kept operator …`, and carries the list through. Basics' Reset clears a mark so the next inference lands. Operators set families through `business-place-update` with `family_keys` (1–7 known slugs, or `[]` / null to clear; 400 `unknown_family` or `too_many_families`); the list is stored in catalog order and the answer carries `familyStored` and `place.operator_fields`.
- The Enricher seeds no reservation endpoint and writes no popular times ([Reservations](../reservations/README.md)).

## The three texts

Three texts come out of steps 2 and 7, each with one reader, and none is collapsed into another:

- the **identity note** (step 2, read by the Resolver at step 3; never stored, never the source of a URL);
- the **SERP Summary** (step 2, read by the Presentation prompt; never stored);
- the **Presentation** (step 7, `description`; what a guest reads);
- the **Semantic Summary** (step 7 writes it, step 8 embeds it; `embedding_source_text`; what the search index reads).

Embedding the Presentation would bloat the vector with narrative; showing the Summary would shrink the profile to a stub.
