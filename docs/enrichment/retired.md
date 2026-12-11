# Retired

One line per dead part of the Enricher, so nobody rebuilds it. Retired add limits are in [the paid add](../creation/paid-add.md); the retired Premier grant is in [Edit](../updation/edit.md).

- **The enrichment stage path** (the `enricher-cron-enrich-place-*` functions, the `run_place_enrichment_stages` poller, the `place_research` table) — removed 2026-10-28. Render is the one Enrich runner.
- **Enrich depths (Weak / Strong / Quick) and the Overwrite switch** — removed 2026-10. There is one Enrich.
- **`mesita_categories`, `google_primary_type`, `name_embedding`, `places.selected`** — dropped 2026-10-28. Google categories come from the taxonomy trigger; there is no name vector and no Selected mark.
- **The Pulse and Menu steps** — removed (MESITA-2027). Liveness is a subprocess of Details; the menu is operator input the Enricher never derives.
- **The Mesita name** (a model-inferred display name and its name door) — removed 2026-12-11. The place's name is Google's.
