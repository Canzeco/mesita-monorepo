# Enrichment

How a place gets filled in after Create. **Enrich** (Deep Enrich on screen) runs the ladder, steps 1–8, on Render and writes the profile once. It sits between [Creation](../creation/README.md) and [Updation](../updation/README.md), which share its machine. Four verbs, run from admin **Multiple Places** (Google Search · Mesita Search · **Mesita Create · Mesita Edit · Mesita Delete**) and from a place's Admin tab: **Create** mints a basic profile, **Enrich** (Deep Enrich) fills it, **Update** (Fast Update, and Deep Update for reviews and followers) refreshes it, **Edit** enables, disables or deletes. There is no umbrella word on any screen; code identifiers say `crenup` (`CRENUP_STEPS`, `enrich_crenup*`, `_shared/enrich/crenup-ladder.ts`, `_shared/enrich/crenup-report.ts`, `_shared/enrich/crenup-prompts.ts`). **The Enricher** is the pipeline that runs Create and Enrich; the route, the config section and the EF names say Enricher (`/enricher-config`, `section: "enricher"`).

The spec this pipeline fills (the profile, field ownership, the vocabularies) is 🗺️ **Atlas**. Discovery decides who sees a place (🧭 **Discovery**). On any conflict Rules win, and code beats this page: fix drift here, the same session.

## Topics

- [Creation and Updation — the Operations pages](operations-pages.md)
- [The ladder — nine steps, two flows](ladder.md)
- [Enrich (1–8)](ladder-enrich.md)
- [Images](ladder-images.md)
- [Description](ladder-description.md)
- [The order is load-bearing](ladder-order.md)
- [What stops a run](ladder-stops.md)
- [The completeness meter](ladder-completeness-meter.md)
- [The three texts](ladder-three-texts.md)
- [The machine that runs it](machine.md)
- [Channels, sources and models](channels-sources-models.md)
- [When it runs](when-it-runs.md)
- [Triggers and pins](triggers-and-pins.md)
- [Retired](retired.md)
