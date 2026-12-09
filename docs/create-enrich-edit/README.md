# Create · Enrich · Edit

How a place enters Mesita and gets filled in. Four verbs, run from admin **Multiple Places** (Google Search · Mesita Search · **Mesita Create · Mesita Edit · Mesita Delete**) and from a place's Admin tab: **Create** mints a basic profile, **Enrich** (Deep Enrich) fills it, **Update** (Fast Update, and Deep Update for reviews and followers) refreshes it, **Edit** enables, disables or deletes. There is no umbrella word on any screen; code identifiers keep the old one (`CRENUP_STEPS`, `enrich_crenup*`, `_shared/enrich/crenup-ladder.ts`, `_shared/enrich/crenup-report.ts`, `_shared/enrich/crenup-prompts.ts`). **The Enricher** is the pipeline that runs Create and Enrich; the route, the config section and the EF names say Enricher (`/enricher-config`, `section: "enricher"`).

The spec this pipeline fills (the profile, field ownership, the vocabularies) is 🗺️ **Atlas**. Discovery decides who sees a place (🧭 **Discovery**). On any conflict Rules win, and code beats this page: fix drift here, the same session.

## Topics

- [The four verbs](four-verbs.md)
- [Creation and Updation — the Operations pages](operations-pages.md)
- [Google review history and Foursquare popularity](review-history-and-popularity.md)
- [A. The ladder — nine steps, two flows](ladder.md)
- [Create (0 · 1 · 7 · 8)](ladder-create.md)
- [Enrich (1–8)](ladder-enrich.md)
  - [6 · Images](ladder-images.md)
  - [7 · Description](ladder-description.md)
- [The order is load-bearing](ladder-order.md)
- [What stops a run](ladder-stops.md)
- [The completeness meter](ladder-completeness-meter.md)
- [The three texts](ladder-three-texts.md)
- [A2. The machine that runs it](machine.md)
- [B. Channels, sources and models](channels-sources-models.md)
- [C. When it runs](when-it-runs.md)
- [D. Triggers and pins](triggers-and-pins.md)
- [E. Opens from Google](opens-from-google.md)
- [F. The add funnel](add-funnel.md)
- [Retired](retired.md)
