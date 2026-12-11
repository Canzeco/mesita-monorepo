# The Updation page

Admin › Configurations › **Updation** (`/enricher-config/uprich`; `/enricher-config/enrichment` and `/enricher-config/updating` redirect here) is where an operator sets when each refresh level runs and, for Deep Enrich, how the Enricher behaves. It configures; it never runs anything. The page is `apps/web-admin/src/app/(app)/enricher-config/UpdationView.tsx`, rendered by the same client as [the Creation page](../creation/creation-page.md) (`CrenupClient.tsx`).

## Three cards, one anatomy

Three cards, cheapest first: **Fast Update**, **Deep Update**, **Deep Enrich**. Each renders from `UPDATION_LEVELS` (`crenup-steps.ts`) and shows:

- its purpose and who it runs on (All places, or No owner for Deep Enrich);
- a cost tag naming the vendors paid (Google; Apify; Apify · Firecrawl · Perplexity);
- what it refreshes, as chips: Fast Update lists Name on Google, Hours, Phone, Address and location, Price level, Rating and review count, Pulsing, Tags and types, Google's summary, Links Google lists; Deep Update lists Google stars and review count, the 100 newest Google reviews, Instagram followers, Facebook followers, Visiting hours. These chips are written by hand and must follow the code that writes ([Fast Update](fast-update.md), [Deep Update](deep-update.md));
- **When it runs**: the On switch (Fast and Deep Update only), **First after N views** and **Then every M views**, and one line in words of the views they make (`viewsLine`, which mirrors the server's triggers: "Right after the place is created, then at views M, 2M…", "From view N, then at N+M…", "Once, at view N"). Off, the line reads Off and the numbers lock ([view levels](view-levels.md)).

**Deep Enrich** also holds its cost estimate for one place (published vendor rates, not a bill), its steps 1–8 in run order (each row has id `f-<key>`, so the Creation page's step chips land on it, with a link to that step's settings) and the settings those steps read: Links (candidates per source and the Resolver's prompt), Reviews (the 100 newest, fixed), Images (the image funnel and its two editable prompts) and Models and prompts. Those settings are [the Enricher settings](../enrichment/console.md).

Under the cards, an FAQ (`faqs.tsx`, `UPDATION_FAQS`) answers in plain words: what each level refreshes, what counts as a view, what 0 means, what the On switch does, why Fast Update matters for ranking, what else runs Deep Enrich and what it costs.

## Saving

One Save writes every number and switch on the page through `admin-config-update` with `section: "enricher"`, sending only the keys this page changed and the stamp it loaded; a stale stamp is refused 409 and nothing is written. A failed load shows defaults, says so at the top and disables Save. The full mechanics are [the Enricher settings](../enrichment/console.md). The console documents the live values; this page never copies them.
