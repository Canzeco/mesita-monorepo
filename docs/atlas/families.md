# B2. Mesita Families

**What a family is.** A family is what a guest is in the mood for when they would look for a place. The guest catalog is twenty-five families in `public.place_families`, in this order: Restaurants, Coffee, Bar (kinds of place) · Breakfast, Brunch, Dinner (time of day) · Quick, Tacos, Seafood, Asian, European, Fancy, Steak, Japanese, American, Healthy, Italian, Sushi, Pizza, Burgers, Arabic, Dessert (cuisine and mood) · Club, Fun, Casino (going out). **Undefined** (`undefined`) sits last: the leftover bucket, never a guest chip, and only ever alone (`atlas_family_slugs_valid`). Every reader uses the catalog's order, which means nothing about rank: a family row ranks its places by score alone.

**Labels.** Each label is one word a guest says: a moment, a pace (Quick), a dish or a cuisine, at most nine letters so Home's family column draws it on one line; Restaurants is the one exception. A slug stays when its label changes: `quick_bite` reads Quick, `sweet` reads Dessert, `drinks` reads Bar, `night_out` reads Club. Families wear an emoji on the family row and in admin; the phone draws each family as a Fluent Emoji Flat picture (`apps/mobile/src/components/family-pictures.ts`), the same on Home's and Search's chips and in the place's Tags box. No Google category wears a family's emoji.

**What some families hold.** Restaurants is the wide table, a fact from the main Google category. Bar is the whole drinking table: bars, pubs, breweries, beer gardens, cocktail and lounge bars, wine bars, wineries, hookah and sports bars, and a place whose name or main Google category is a bar, pub, cantina, brewpub or bar and grill. Club is the night out. Dinner is a dinner destination: the sit-down evening restaurant where the evening meal is the occasion (every Fancy restaurant and steakhouse; bistros and Italian, Spanish, French, Mediterranean or European places with table service; places for date nights and booked tables), not any restaurant that also serves at night. Arabic is Monterrey's "comida árabe" and the eastern Mediterranean shore (Lebanese, Turkish, Greek, Israeli, Moroccan). Fun and Casino are the exception to the table rule, kept because those venues sell early deals. Families intersect on purpose, as a list with no first: a taqueria is Tacos and Quick, a pizzeria Pizza and Italian, a café Coffee and Breakfast.

## Inferred, not mapped

A place's families are **inferred by a model and stored** in `places.family_keys`; there is no category ↔ family dictionary in the database. The Description step's one model call returns them beside the Presentation and the tags, on Create's door and on every Enrich ([the Description step](../create-enrich-edit/ladder-description.md)). The place reader answers the stored list, re-sorted by family order on guest paths, else `['undefined']`; SQL readers call `place_family_keys(p.family_keys)` (the three-argument form was dropped by `20270126102000_storage_doors_and_client_grants.sql`).

**The prompt** (`_shared/places/families-infer.ts`). Every family carries a meaning the model reads: `FAMILY_MEANINGS` is the master, and Configurations › Atlas shows each meaning beside its family. The rule (`familiesRule(stage)`) says a family must match its meaning and a guest browsing it would be glad to find the place; an amenity (welcoming kids, serving alcohol, music, open late) never earns one; cuisine and meal families are given whenever true; when unsure, leave a family out, but return the closest one rather than none. The count is a suggestion: usually one to three on Create, one to four on Enrich, more only when the sources clearly support each. The prompt also says what Google's categories suggest, limited to `HINT_FAMILIES` (the cuisines plus Coffee, Breakfast and Brunch), never a venue or generic family.

**Restaurants is added by code.** It is never offered to the model, which may return an empty list for a plain restaurant: `settleRestaurants` adds Restaurants to every place whose main Google category is a restaurant (`isRestaurantType`). It may go past the stage limit, never past seven.

**Limits.** Seven is the hard cap (`ENRICH_FIELD_LIMITS.familiesPerPlace`, held by `pickFamilies`, the editor and the database). Below it each stage has its own limit on Configurations › Atlas › Limits (defaults Create 3, Enrich 5; [where a profile is managed](profile-management.md)). A place whose main Google category is not allowed stores none and reads Undefined. A reply with nothing usable keeps the stored list. Every family write logs `{fn:"families", caller, placeId, source, picked, outcome}`.

**An operator's list sticks.** Families are editable on the place's Profile › Basics: a hand-set list is operator-owned (`enrichment_sources.operator_fields` lists `family_keys`), every Enrich keeps it until the row's **Reset**, and an emptied list makes the place Undefined and owns nothing. The save takes 1–7 known slugs, or `[]` / null to clear, and answers 400 `unknown_family` or `too_many_families` (`_shared/places/place-families-body.ts`).

Google-only search cards (`_shared/discovery/google-stub.ts`) carry no stored list; they take the families the code map gives their Google types (`placeFamilies`).

## Re-pick and the eval

**Re-pick families** (the Multiple Places card; EF `admin-families-repick`, called by an admin or by the agent's service role) re-runs the families prompt on live places in batches and writes only through the RPC `admin_repick_family_keys`. It skips places whose list an operator owns, places mid-Enrich and places whose category is not allowed (it never writes null), compares the list it read, and records an `admin_operator_events` undo row (source `repick-families` or `repick-families-agent`, hidden from Recent activity). Revert a run:

```sql
update places pp set family_keys = case when jsonb_typeof(e.detail->'before') = 'array' then array(select jsonb_array_elements_text(e.detail->'before')) end
from admin_operator_events e
where e.source like 'repick-families%' and e.detail->>'run_id' = '<run_id>' and pp.id = e.place_id
  and pp.family_keys is not distinct from (case when jsonb_typeof(e.detail->'after') = 'array' then array(select jsonb_array_elements_text(e.detail->'after')) end);
```

An admin reset empties the event table, and rows older than 365 days are swept, so either ends a run's revertability.

**Before any change to a meaning or the model, run the eval:** `cd supabase && deno task families-eval` scores the re-pick and Enrich prompts on a 40-place answer key (two blind labellers, agreed pairs only; Restaurants computed from Google, Brunch marked contested) against the bar: false picks of the retired `family` slug ≤ 2, Bar ≤ 5, Dinner ≤ 6, precision ≥ 0.85, Dinner and Bar recall ≥ 0.8, cuisine recall no lower than the snapshot. Create's prompt is not gated. A rule that venue families need Google backing was measured, gained nothing, and is not built.

**History.** Families were fifty (2026-10-26), then forty, thirty-seven, thirty (2026-11-21), and the official twenty-five since 2026-11-23 (MESITA-4820: Restaurants and Brunch joined, Mexican left, Wings folded into American, `night_out` reads Club; stored lists re-keyed). Until 2026-10-27 a category ↔ family dictionary mapped them (dropped by MESITA-2891). Every place was re-picked live with the current meanings on 2026-11-24 (MESITA-4822).
