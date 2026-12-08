# Create · Enrich · Edit

How a place enters Mesita and gets filled in. Four verbs, each its own box on admin **Multiple Places** (Google Search · Mesita Search · **Create · Enrich · Update · Edit**): **Create** mints a basic profile, **Enrich** fills it, **Update** refreshes Google's facts, **Edit** enables, disables, sets Premier or deletes. There is no umbrella word on any screen; code identifiers keep the old one (`CRENUP_STEPS`, `enrich_crenup*`, `_shared/crenup-ladder.ts`, `_shared/crenup-report.ts`, `_shared/crenup-prompts.ts`). **The Enricher** is the pipeline that runs Create and Enrich; the route, the config section and the EF names say Enricher (`/enricher-config`, `section: "enricher"`).

The spec this pipeline fills (the profile, field ownership, the vocabularies) is 🗺️ **Atlas**. Discovery decides who sees a place (🧭 **Discovery**). On any conflict Rules win, and code beats this page: fix drift here, the same session.

## Topics

- [The four verbs](four-verbs.md)
- [A. The ladder — nine steps, two flows](ladder.md)
- [Create (0 · 1 · 7 · 8)](ladder-create.md)
- [Enrich (1–8)](ladder-enrich.md)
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
