# Retired

One line per dead subsystem, so nobody rebuilds it.

- **The enrichment stage path** (the `enricher-cron-enrich-place-*` functions, the `run_place_enrichment_stages` poller, the `place_research` table) — removed 2026-10-28. Render is the one Enrich runner.
- **Enrich depths (Weak / Strong / Quick) and the Overwrite switch** — removed 2026-10. There is one Enrich.
- **`mesita_categories`, `google_primary_type`, `name_embedding`, `places.selected`** — dropped 2026-10-28. Google categories come from the taxonomy trigger; there is no name vector and no Selected mark.
- **Add limits per account** (the daily `places_added_per_account_day` and the monthly `enrichConsumerCreatesPerMonth`) — removed 2026-12-07. Nothing counts adds.
- **Edit › Premier, the operator grant** — removed 2026-11. Only a payment sets Premier.
