# Known limits

What Discovery does not do today, and the traps an operator or a developer meets first. Each line is a fact about the shipped code; when one is fixed, the line goes.

## Ranking

- **No Premier, no difference.** While no place holds Premier (or old Max days), every feed equals its Organic lane plus plain places in the ad slots.
- **No preview of a lane.** The admin cannot preview a recipe before saving it. One place's numbers are on its Scores card in the Business app; the score overlay on Home's photos (no switch in the console since MESITA-7319) is the only live readout ([The score › Reading a score](the-score.md#reading-a-score)).
- **If Home reads like a pure distance sort**, check the lane's Half distance first (a very small one turns the list into one), then the Google exponent, then the Distance exponent.
- **Premier has no distance limit and no share cap** on Home: a far Max place can rank near the top of the ad slots, with a Premier tag.
- **The order stops at 1,000 ids** (`CATALOG_ORDER_CAP`) and says so (`summary.capped`).
- **Families are stored per place** (`family_keys`), not read from Google's live types, so a place's families change only when its profile is re-enriched or edited.
- **Timing ignores holidays** and special closures: the Rush table is a normal week.
- **Commerce ranks only the two payment lists**: Home and Map lanes lock its exponent at 0 ([The score › Commerce](the-score.md#commerce)).

## Pipelines

- **On mesita.ai Memo only looks**: a visitor has no account, so it finds places and checks hours but never books ([Chat agent](../chat-agent/README.md)).
- **Deep's kNN** runs in Postgres over every gated place (`deep_knn`), an exact distance sort with no pool cap.
- **The Chat Agent's area read** (`areaMesitaPlaces`, `area-chat.ts`) walks the whole 15 km box by id, up to 10 pages of 1,000 rows (`CATALOG_SCAN_PAGES_MAX`, `CATALOG_SCAN_PAGE` in `area-read.ts`), then ranks in TypeScript. The Map and Home rank in SQL with no row cap.
- **The Chat Agent cannot filter a search by time**: it checks one place's hours at a time. It names Mesita places only.
- **No events.** Mesita Social Search has no engine.
- **No web retrieval.** No source searches the open web.

## Shipping

- **A `_shared/discovery` change reaches only the functions that were redeployed.** After merging one, check that every calling Edge Function redeployed: the `deploy proof` job of `supabase-deploy.yml` lists them. See [Functions](../functions/README.md).
- **The Google mapping fails silently.** If the translation from `place_google` columns to the score's stars and reviews breaks, every place scores 0 and the logs still look healthy.
