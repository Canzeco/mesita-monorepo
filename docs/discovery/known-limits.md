# G. Known limits

- While no place is Premier, every list equals its Organic lane. There is no Admin preview of a recipe: one place's numbers are on its Scores card in the Business app.
- `order` stops at `CATALOG_ORDER_CAP` = 1,000 ids and says so (`summary.capped`).
- The half distances, the exponents and the bar's floor are operator numbers, and the readout to measure them continuously is unbuilt (the temporary score tags are the stand-in). If Home reads like a pure distance sort, check the lane's Half distance first (a very small one makes it one), then the Google exponent, then the Distance exponent.
- Premier has no distance limit and no share cap on Home: a far Max place can rank near the top of its ad slots, marked "Promoted" (`PremierBadge`).
- Deep's kNN runs in Postgres over every gated place (`deep_knn`), an exact distance sort, no pool cap. Chat's Area read (`areaMesitaPlaces`) walks the whole 15 km box by id, up to 10 pages of 1,000 rows (`CATALOG_SCAN_PAGES_MAX`, `CATALOG_SCAN_PAGE`), then ranks. The Map and the Catalog rank in SQL with no row cap.
- A place's families are stored per place, not read from Google's live `types[]`.
- Chat's intent has no time of day or open-now; Chat names Mesita places only. Social has no events engine. Web retrieval is unbuilt.
- After a `_shared` change, check that every calling Edge Function was redeployed (`supabase-deploy.yml`'s `deploy proof` job lists them).
