# Mesita Families

A Mesita Family is what a guest is in the mood for when they would look for a place: Coffee, Tacos, Brunch, Club. There are twenty-five. Guests read a place's families in its Tags box, and a place with none shows nowhere; no bar filters by family (Pato, MESITA-8271: [the bar](../guest-web/discover.md) is All · Premier · Partners). A place can sit in up to seven families, stored in `places.family_keys`. A language model infers them from the place's sources on Create and on every Enrich; code adds Restaurants to every restaurant; the place's team or Mesita staff may correct the list, and a correction sticks.

## The twenty-five

The catalog is the table `public.place_families`, seeded by `seed_place_families()` (`20261124040000_official_families.sql`), in this order:

- **Kinds of place:** Restaurants, Coffee, Bar.
- **Time of day:** Breakfast, Brunch, Dinner.
- **Cuisine and mood:** Quick, Tacos, Seafood, Asian, European, Fancy, Steak, Japanese, American, Healthy, Italian, Sushi, Pizza, Burgers, Arabic, Dessert.
- **Going out:** Club, Fun, Casino.

**Undefined** (`undefined`) sits last. It is the leftover answer for a place with no family: never shown to a guest, never stored inside a list (an empty list is stored as null and reads Undefined). Every reader uses the catalog order. The order says nothing about rank ([Discovery](../discovery/README.md)).

**Labels and slugs.** Each label is one word a guest says, at most nine letters so a chip draws it on one line; Restaurants is the one exception. A slug never changes when its label does: `quick_bite` reads Quick, `sweet` reads Dessert, `drinks` reads Bar, `night_out` reads Club.

**Pictures.** Each family has an emoji in the table, shown in Admin and for a place with no photo. The phone draws each family as a Fluent Emoji Flat picture (`apps/mobile/shared/src/components/family-pictures.ts`) in the place's Tags box. No Google category wears a family's emoji.

## What each family means

Every family carries a one-line meaning the model reads. The master copy is `FAMILY_MEANINGS` in `_shared/places/families-infer.ts`, and Settings › Places › Categories shows a family's meaning when its chip is clicked. A few are worth knowing:

- **Restaurants** is the wide table. It is a fact of the main Google category, not a judgement, so code sets it.
- **Bar** is the whole drinking table: bars, pubs, breweries, cantinas, cocktail, wine and sports bars, and any place whose name or main Google category is a bar, pub, cantina, brewpub or bar and grill. Not a restaurant that merely serves beer.
- **Club** is the night out: a nightclub (antro) with a dance floor or DJs, a late-night party, live bands. Not a quiet lounge or rooftop.
- **Dinner** is a dinner destination: a sit-down restaurant people choose for the evening meal (every Fancy restaurant and steakhouse; bistros and European restaurants with table service; places for date nights and booked tables). Not every restaurant that is open at night.
- **Brunch** is weekend brunch as a main reason to go, not every café that serves breakfast.
- **Arabic** is Monterrey's "comida árabe" and the eastern Mediterranean: Lebanese, Turkish, Greek, kebab.
- **Fun** and **Casino** are the exceptions to "a Mesita place is a table", kept because those venues sell early deals.

Families overlap on purpose, as a list with no first: a taquería is Tacos and Quick, a pizzeria Pizza and Italian, a café Coffee and Breakfast.

## How families are inferred

There is no category-to-family table in the database. The Description step makes one model call that returns the Presentation, the tags and the families together, on Create's door (`_shared/places/create-door-profile.ts`) and on every Enrich (`_shared/enrich/enrich-synthesis.ts`). The step itself is in [Enrichment](../enrichment/README.md).

**The prompt** (`_shared/places/families-infer.ts`):

- **The list.** Every family except Undefined and Restaurants, each with its meaning (`familyVocabularyLines`).
- **The rule** (`familiesRule`). A family must match its meaning, and a guest browsing it would be glad to find the place. An amenity never earns a family: welcoming kids, serving alcohol, music or being open late is not Bar or Club. Cuisine and meal families are given whenever true. When unsure, leave a family out, but return at least the closest one; only a plain restaurant that matches nothing may get an empty list.
- **The count** is a suggestion in the prompt: usually one to three on Create (thin Google signals), one to four on Enrich, more only when the sources clearly support each. It never asks for more than the stage's limit.
- **The Google hint** (`familyHintLine`). One line says which families Google's categories suggest, limited to `HINT_FAMILIES` (the cuisines plus Coffee, Breakfast and Brunch). It never names a venue or generic family, because the code map would push Bar onto every bar and grill and Dinner onto every sit-down cuisine. The hint is evidence, not a whitelist.

**After the reply:**

1. `pickFamilies` keeps known slugs (a label is matched back to its slug), drops Undefined, unknown and repeated entries, and stops at the stage's limit. Nothing usable means "keep the stored list".
2. `settleRestaurants` puts Restaurants first on every place whose main Google category is a restaurant (`isRestaurantType`). It may go past the stage's limit, never past seven. For a restaurant the model answered with an empty list, Restaurants alone is the answer.
3. `familiesToStore`: a place whose main Google category is not allowed stores none and reads Undefined ([the category gate](google-categories.md)).

Every family write logs one line, `{fn:"families", caller, placeId, source, picked, outcome}`.

## Limits

Seven is the hard cap: `ENRICH_FIELD_LIMITS.familiesPerPlace`, held by `pickFamilies`, the editor and the database trigger. Below it, Create and Enrich each have a live limit on Settings › Places › Categories › Limits ([where a profile is managed](../places/profile-management.md)).

## Reading families

The place reader answers the stored list, else `['undefined']` (`_shared/places/place-read.ts`); guest paths re-sort it into catalog order. SQL readers call `place_family_keys(p.family_keys)`. Google-only search cards (`_shared/discovery/google-stub.ts`) have no stored list, so they take the families the code map gives their Google types (`placeFamilies`).

## Editing a place's families

Families are editable on Profile › Basics, by the place's owner and editors and by Mesita staff, through `business-place-update`. The body takes 1 to 7 known slugs (deduplicated and stored in catalog order), or `[]` or null to clear (`_shared/places/place-families-body.ts`). Refusals are 400 `invalid_family_keys`, `too_many_families` or `unknown_family` (which names the slugs, so a stale page can be reloaded).

A saved list is operator-owned: `enrichment_sources.operator_fields` lists `family_keys`, and every Enrich and every re-pick keeps it until the row's **Reset**. An emptied list makes the place Undefined and marks nothing, so the next Enrich infers again.

To re-run the families prompt over places already stored, see [Re-pick and the families eval](repick-and-eval.md).
