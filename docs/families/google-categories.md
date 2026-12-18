# Google categories and the category gate

A place's Google categories are Google's own place types (Places API Table A, such as `taco_restaurant` or `wine_bar`), kept to the list of types Mesita allows. No model picks them and nobody edits them. The first one is the place's **main category**, shown on its profile. The main category also decides whether a place may be on Mesita at all: that is the category gate.

## How a place gets them

1. Create, Fast Update and the Enricher's Details step write Google's full list for the place, primary type first, to `place_google.google_source_types`. Before storing, the write door drops Google's Table B markers (`point_of_interest`, `establishment`, `food`, the address parts), which name no kind of place (`_shared/integrations/google/google-table-b.ts`).
2. The trigger `place_google_taxonomy` keeps the types that are in the allow-list, in Google's order, as `place_google.google_types`. There is no cap. If none is allowed, the stored list is left as it was.
3. The trigger `place_google_category` copies the first one to `places.category`, saved as Google spells it, and writes `category_label`, the slug made readable ("Fine dining"). A first type outside the allow-list changes nothing. A place with no allowed type keeps the category `undefined`.

A direct write of `google_types` with a type outside the allow-list is refused (`unknown google category`). `business-place-update` answers 400 `read_only_field` to any attempt to send `category`, `category_label`, `google_types` or `google_source_types`.

No Google category name wears an emoji: Admin's chips, the Categories table and the place screen's category line show the name alone. Each Google type does have one cosmetic emoji in code (`packages/place-profile/src/lib/google-type-emoji.ts`, every Table A type, repeats allowed), drawn only on a guest card that has no photo. It is not stored, not edited and never part of a label.

## The allow-list

`public.catalog_membership` holds one row per Google category allowed on Mesita. A CHECK refuses a switched-off row, so the table is exactly the allowed set and no place can store a type outside it. The table survives an admin database reset through its `admin_reset_preserve` row.

Google's full Table A list lives only in code (`GOOGLE_TYPE_SUPER` in `_shared/integrations/google/google-type-super.ts`). Settings › Places › Categories shows two columns under one search: **Allowed on Mesita**, from the table, and **Not allowed**, which `admin-families-get` computes from the code list (`notAllowedCategories`) and never stores.

**What is allowed.** A Mesita place is a table: somewhere a guest sits, orders and pays a bill, which is what reservations and prepayments need. Allowed are every restaurant cuisine, cafés and bars, and the venues of Fun and Casino (bowling, arcades, karts, golf, paintball, race courses, rinks, water and amusement parks, casinos), kept because they sell early deals. Not allowed are:

- places that are not a table: zoos, cinemas, spas, museums, markets, concert halls, stadiums, vineyards, candy and chocolate shops, roasteries, stands, delivery and takeaway counters, food courts (`RETIRED_RAIL_TYPES`);
- public places nobody runs (parks, plazas, fountains, monuments, beaches, marinas) and the places a guest goes to alone (gyms, courts, studios, salons, barbers, tattoo studios) (`NO_FAMILY_TYPES`);
- shops, lodging, offices, services and transit.

These sit in no family.

## The category gate

**No family is a real answer.** A place whose main Google category is not allowed gets no families, reads Undefined, and never reaches a guest surface: Discovery's `familyGate` (`_shared/discovery/area-score.ts`) drops any candidate with no guest family. It is never forced onto the nearest family.

**Create refuses it.** `createMinimalPlace` (`_shared/places/create-place.ts`) answers 422 `category_not_on_mesita` when the main category (the first of Google's types that is in the catalog) is not allowed. A failed read of the allow-list refuses too. The guest app's add-a-place preview uses the same verdict (`_shared/places/consumer-create-verdict.ts`), so it never offers what Create would refuse ([Creation](../creation/README.md)).

**One rule in code.** Before Create reads the table, the shared check `primaryTypeClearsMapTypes` (`_shared/discovery/map-engine.ts`, used by Create, guest Search and admin discovery) admits a Google type exactly when the code map gives it a guest family (`familiesForGoogleType`, `_shared/discovery/sourcing.ts`); Undefined is not one. Creation has one live switch that skips both type checks while keeping the rating and review floors; a place created that way with no allowed type lands on Undefined.

**The table and the code must agree.** The weekly pipeline audit (`scripts/pipeline-audit.ts`) compares the cloud allow-list with the code map and reports `PA-MEMBERSHIP-DRIFT` (`:empty`, `:none-enabled`, `:count`, `:gate`) when they differ. So allowing or disallowing a category is one PR that moves the type in `_shared/places/catalog-families-dictionary.ts` (or `catalog-families-excluded.ts`) and inserts or deletes its `catalog_membership` row in a migration.

## The code map

These code files mirror the database seeds and change in lock-step with them:

- `_shared/places/catalog-families.ts`: the family list (`CATALOG_FAMILIES`) and `familyChips`.
- `_shared/places/catalog-families-dictionary.ts`: each Google type's families (`familiesForCatalogSlug`).
- `_shared/places/catalog-families-excluded.ts`: `NO_FAMILY_TYPES` and `RETIRED_RAIL_TYPES`.
- `_shared/integrations/google/google-type-super.ts`: the coarse group of every Table A type.

`_shared/places/place-taxonomy.ts` keeps only family helpers. The code map gives a Google type a list of one to four families with no first. It is used for three things: the gate above, the Google hint in the families prompt, and the families of Google-only search cards (`placeFamilies`, read by `_shared/discovery/google-stub.ts`). It never decides a stored place's families, which a model infers ([Mesita Families](mesita-families.md)).
