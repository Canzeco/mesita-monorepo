# Enrichment

Enrichment is the build: the run that researches a place on the web and writes its full profile. It re-reads Google, asks a web-search agent what the place is, finds its own website and social accounts, scrapes its Instagram, Facebook and Google reviews, ranks its best photos, writes Mesita's description, tags, families and zone, and embeds a summary for search. [Create](../creation/create.md) runs it for every new place, which stays hidden until it ends; **Rebuild** runs it again later on places with no owner. A place becomes **Enriched** (`place_enrichment.enriched_at` set) only when such a run completes. It never runs on a place with a live owner: an owned place's profile is the owner's. On screen the word is Rebuild (and Create); Enrich and Deep Enrich survive only in code and EF names.

The work follows one numbered sequence, **the ladder**: `0 Seed · 1 Details · 2 Serp · 3 Links · 4 Social · 5 Reviews · 6 Images · 7 Description · 8 Vectors`. Create runs 0–8 (0, 1 and a quick 7 · 8 in the Edge Function, then 1–8 on Render); Rebuild runs 1–8. The build runs on **Render** (`render/`), one task per place, and commits through one Edge Function write that refuses to overwrite a person's edit made meanwhile. It starts at create, every M clicks on a place with no owner, on a click that retries a failed first build, and when an admin presses Rebuild ([when it runs](when-it-runs.md)). Each run records what it cost and which steps landed. Keeping a place current between builds (Fast Update, Deep Update) is [Updation](../updation/README.md).

Key words: **the Enricher** (the pipeline; the route, config section and EF names say enricher), **Scout** (the web-search agent of step 2), **Resolver** (the agent of step 3 that picks links), **Sync** (steps 4–5, shared with Deep Update), **Presentation** (the guest-facing description), **Semantic Summary** (the text the search index embeds), **pin** (a person's edit the Enricher must keep). Code identifiers say `crenup` (`CRENUP_STEPS`, `_shared/enrich/crenup-ladder.ts`, `crenup-report.ts`, `crenup-prompts.ts`); no screen does. The profile this fills, and who owns each field, is [Places](../places/README.md).

## Topics

- [The ladder](ladder.md)
- [Enrich (1–8)](ladder-enrich.md)
- [Images](ladder-images.md)
- [Description](ladder-description.md)
- [The completeness meter](ladder-completeness-meter.md)
- [The machine that runs it](machine.md)
- [When it runs](when-it-runs.md)
- [Triggers and pins](triggers-and-pins.md)
- [Channels, sources and models](channels-sources-models.md)
- [The Enricher settings](console.md)
- [Retired](retired.md)
