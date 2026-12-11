# Create (0 · 1 · 7 · 8)

1. **Google spine and liveness** — `fetchGoogleBasics` on the Google Place ID. A place Google reports `CLOSED_PERMANENTLY` is refused (422 `place_permanently_closed`) before any row exists.
2. **Discovery › Map gate** — the same allowlist as Search; an ineligible place gets a 422.
3. **Atlas gate** — the main Google category must be enabled on Mesita (`catalog_membership.enabled`); otherwise 422 `category_not_on_mesita`.
4. **0 Seed** — dedupe on the Google Place ID and mint the `places` row (a trigger adds its 1:1 `place_google` / `place_foursquare` / `place_enrichment` / `place_settings` rows) with `content_state = ready` and `enriched_at` null. `google_source_types` stores Google's types, primary first; the taxonomy trigger derives `google_types` and the shown `category`. The first Google photo is mirrored into `place-images` so the place has a thumbnail. The spine's own website and phone are the trusted seed; no caller supplies channels.
5. **1 Details** is stamped (`meta.via = 'create'`).
6. **7 Description, the door** — one batched OpenAI prompt over the thin Google signals (`_shared/places/create-door-profile.ts`) writes the Presentation, Mesita tags, Mesita families, the Mesita zone, `reservations_enabled` and the Semantic Summary. It infers no name: the name is Google's. Best effort: nothing here fails the create.
7. **8 Vectors** — the Semantic Summary is embedded in the same call, so a new place is searchable from birth.

Create itself never enriches. Past its response, `createMinimalPlace` hands the place to `_shared/places/updation-at-create.ts`, which starts any Updation level whose **First after N views** is 0 ([the Operations pages](../enrichment/operations-pages.md)); a Deep Enrich started there carries the trigger `on_create`. A created place shows on the Map (gray, "Basic Mesita profile") and in Places like any other place; Discovery has no ready gate. Its high-water reads **1**: Create stamps 1, 7 and 8, and 2–6 are a gap.

**Enriched** is `place_enrichment.enriched_at` set — an Enrich run completed. It is never `content_state` and never the high-water: `ready` only means the profile can be shown. Profile States on the place's Admin tab reads Enriched from `enriched_at` alone.
