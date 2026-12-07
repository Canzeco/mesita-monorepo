# Retired

- **Crenup** and **Intake** — the old umbrella words, banned from screens since 2026-10-10; code identifiers keep "crenup".
- **The enrichment stage path** — the three `enricher-cron-enrich-place-*` functions, `enricher-edgefunc-store-place-images`, the `run_place_enrichment_stages` poller and its cron job, and the `place_research` table, removed 2026-10-28. Render is the one Enrich runner.
- **Weak / Strong / Quick and the Overwrite switch** — there is one Enrich; an old job's `depth` or `overwrite` is ignored.
- **`mesita_categories`**, **`google_primary_type`**, **`name_embedding`** and **`places.selected`** — dropped 2026-10-27/28. Google categories are the taxonomy trigger's; there is no name vector; Selected is gone.
- **Link-discovery benchmark (linklab)** — deleted; git history keeps it.
