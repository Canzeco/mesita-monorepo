# D. Triggers and pins

**An event buys a set of subprocesses, not "an enrichment".** The grid — rows are triggers, columns are subprocesses — lives in `app_config.enrichment_triggers`, written only by `admin-config-update` (`section: "enricher"`); no console renders it. The vocabulary is code-defined in `_shared/enrich/enrich-triggers.ts` (never mirror it here); the blob carries only booleans and cooldowns and may be null or partial, because the normalizer fills gaps from code defaults. The EF publishes the vocabulary beside the blob.

**Subprocesses** (purchase units, not a numbering): `google` (step 1, never gated — locked on for every trigger) · `serp` (2) · `links` (3) · `social` (4) · `reviews` (5) · `images` (6) · `synthesis` (7) · `photos` (the storage mirror) · `embedding` (8).

**Triggers:** `on_create` · `on_update` · `on_visit` · `on_order` · `on_reservation_ok` · `on_reservation_failed`.

- `on_reservation_failed` is live: it runs the Google refetch of §C. An empty resolved set runs nothing. Each row has a `cooldownHours` that `place_enrichment_run_open` enforces atomically against `place_enrichment_runs`; the cooldown is a required argument, so a new caller must state its window. The resolved set is recorded on the run row; `wants()` reads it, and NULL means run everything.
- `on_update` is live and seeds nothing: the save (`business-place-update` → `_shared/places/place-update-apply.ts`) reads only its `embedding` cell, to decide whether a save re-embeds; a save never verifies links. Its other seven cells are locked off in code, so wiring the row can never re-scrape over the person who just corrected the record.
- `on_create` has no caller: Create has no path that queues an Enrich. `on_visit`, `on_order` and `on_reservation_ok` are staged: they save and read, but nothing fires them.
- Views and admin Enrich open no run row: a threshold fires once and a manual Enrich is explicit intent.

Two rules live in the defaults. High-frequency triggers never spend money: a visit, an order or a successful reservation buys only the Google refetch. A failed reservation buys only the Google refetch: a wrong number means the stored phone is stale, and the phone comes from the spine, so link rediscovery could not fix it.

**Corrections are not triggers.** When the Reservationist learns the hours are wrong, re-running Details refetches the same wrong hours. A correction is a field write carrying its source, and it must pin the field, or the next run reverts it. The pin half is built (`_shared/enrich/enrich-corrections.ts`): Render's write and the refetch both skip pinned fields. Nothing on the agent side writes a correction yet.

**Field pins.** Pins live in `place_enrichment.enrichment_sources.pins` and expire after 90 days (`CORRECTION_PIN_DAYS`). Admin saves to hours, phone or website (`business-place-update` → `_shared/places/place-update-apply.ts` → `_shared/places/field-correction-writer.ts`) pin those fields. Enrich skips pinned columns. Update respects pins on the Google-owned columns it writes.
