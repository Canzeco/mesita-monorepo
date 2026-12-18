# The Creation page

Admin › Settings › Places › **Creation** (`/families#s-creation`, a section of the Places page; `/enricher-config` and any path under it forward here) configures Create; it does not run it. Creates run from Multiple Places › Create and Single Place › Find, and the page's last line links there ("Create a place ›"). It and the section under it, [Updation](../updation/updation-page.md), share one editor (`useCrenupEditor` in `apps/web-admin/src/app/(app)/enricher-config/CrenupClient.tsx`), saved by the Places page's one Save.

## What the page holds

- **Models** — one picker, **Enricher web search**: the web-search preset the Enricher uses (`enrichPerplexityPreset`), saved with the page's Save. Every other model is fixed in code ([channels, sources and models](../enrichment/channels-sources-models.md)). It was a page of its own until MESITA-7319.
- **Create** — the card for the Create function. Its header says Create runs the whole pipeline, steps 0–8, and the place stays hidden until the build lands. It shows when Create starts (a person adds a place; Discovery's place rules decide whether the add is allowed), when it stops (`CLOSED_PERMANENTLY` refused before any row), the step chips 0–8 (each jumps to its settings below) and a live cost estimate for one place, the whole build (published vendor rates, not a bill). Under it sit the build's settings, which Rebuild reuses: Links (candidates per source and the Resolver's prompt), Reviews (the 100 newest, fixed), Images (the image funnel and its two editable prompts) and Models and prompts ([the Enricher settings](../enrichment/console.md)). Then the add knobs:
  - **Create the profile on open · consumer app** and **· admin app** — whether opening a Google-only result's full profile creates it ([the doors](doors.md)).
  - **Charge to add a place** and **Starts per hour per IP** — the paid add ([the paid add](paid-add.md)). The price itself is on Admin › Prices.
  - **Guest previews per day** — how many new places one guest may preview on the Add sheet in 24 hours. It counts previews, never adds.
  - **Allow places outside the allowed Google categories · every app** — off, Create refuses a place whose main Google category is not allowed; on, it lands on Undefined. This category check is the only gate on a guest's add: there is no minimum Google reviews or stars (MESITA-6901).
- **FAQ** — plain-language answers (`faqs.tsx`, `CREATION_FAQS`).

What Create and Google Search may admit (the place types and floors) lives on Discovery › Search bars, not here ([Discovery](../discovery/README.md)).

## Saving

All these knobs are keys of `app_config.enrichment_config`, saved with the Enricher section. One Save sends only the keys this page changed, with the page's stamp; a stale stamp is refused and nothing is written. A failed load shows the defaults, says so at the top and disables Save. The mechanics are [the Enricher settings](../enrichment/console.md). The console documents the live values.
