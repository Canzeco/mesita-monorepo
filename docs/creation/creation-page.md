# The Creation page

Admin › Configurations › **Creation** (`/enricher-config/creation`; bare `/enricher-config` and any unknown path under it land here) configures Create; it does not run it. Creates run from Multiple Places › Mesita Create and Single Place › Find, and the page's last line links there ("Create a place ›"). The page and its sibling, Configurations › [Updation](../updation/updation-page.md), are one client (`apps/web-admin/src/app/(app)/enricher-config/CrenupClient.tsx`) with one Save each.

## What the page holds

- **Models** — one line linking to Admin › Models, where each AI job's model is set. It copies nothing ([channels, sources and models](../enrichment/channels-sources-models.md)).
- **Create** — the card for the Create function. Its header says it awaits steps 0, 1, 7 and 8 and costs little (Google calls and one prompt). It shows when Create starts (a person adds a place; Discovery's place rules decide whether the add is allowed), when it stops (`CLOSED_PERMANENTLY` refused before any row), the step chips (Seed stays on this page; chips 1, 7 and 8 jump to their rows in Updation's Deep Enrich card) and a live cost estimate for one place (published vendor rates, not a bill). Then the knobs:
  - **Create the profile on open · consumer app** and **· admin app** — whether opening a Google-only result's full profile creates it ([the doors](doors.md)).
  - **Charge to add a place** and **Starts per hour per IP** — the paid add ([the paid add](paid-add.md)). The price itself is on Admin › Payments.
  - **Guest previews per day** — how many new places one guest may preview on the Add sheet in 24 hours. It counts previews, never adds.
  - **Minimum Google reviews · guests** — consumer app only; under it a guest sees the preview but Generate is off.
  - **Allow places outside Atlas's Google categories · every app** — off, Create refuses a place whose main Google category Atlas does not allow; on, it lands on Undefined.
- **FAQ** — plain-language answers (`faqs.tsx`, `CREATION_FAQS`).

What Create and Google Search may admit (the place types and floors) lives on Discovery › Search bars, not here ([Discovery](../discovery/README.md)).

## Saving

All these knobs are keys of `app_config.enrichment_config`, saved with the Enricher section. One Save sends only the keys this page changed, with the page's stamp; a stale stamp is refused and nothing is written. A failed load shows the defaults, says so at the top and disables Save. The mechanics are [the Enricher settings](../enrichment/console.md). The console documents the live values.
