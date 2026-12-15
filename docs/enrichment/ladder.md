# The ladder

Every profile is built by one numbered sequence of steps, the ladder, shared by Create and Enrich: `0 Seed · 1 Details · 2 Serp · 3 Links · 4 Social · 5 Reviews · 6 Images · 7 Description · 8 Vectors`. A step's number is the ladder's, never a flow's, so step 1 is Details for every caller. The vocabulary lives in code (`CRENUP_LADDER` in `_shared/enrich/crenup-ladder.ts` holds steps 1–8; web-admin's `CRENUP_STEPS` adds Seed for the console), and every reader matches on a step **key**, never a number.

## Two flows

- **Create's own function runs 0 · 1 · 7 · 8**, awaiting each, then starts Enrich for the full build ([Create](../creation/create.md)). Seed is Create-only and never stamped: the row existing is the seed.
- **Enrich runs 1–8** in one Render task that writes once ([Enrich 1–8](ladder-enrich.md), [the machine](machine.md)). Steps 2–6 are Enrich-only.

| Step | Key | What it does |
|---|---|---|
| 0 Seed | — | dedupe on the Google Place ID and mint the rows |
| 1 Details | `details` | Google Place Details: the spine (hours, address, phone, website, rating) and liveness |
| 2 Serp | `serp` | the Scout writes an identity note and a SERP Summary |
| 3 Links | `links` | Firecrawl finds candidates, the Resolver picks website, Instagram, Facebook, OpenTable, Uber Eats |
| 4 Social | `social` | Instagram and Facebook followers, bio and posts |
| 5 Reviews | `reviews` | the 100 newest Google reviews |
| 6 Images | `images` | gather, describe, rank and land the gallery |
| 7 Description | `description` | Presentation, tags, families, zone, Semantic Summary |
| 8 Vectors | `embedding` | embed the Semantic Summary |

## The order is load-bearing

- **Serp before Links**: the Resolver cannot choose between five Instagram candidates from a name and a city.
- **Links before Social**: you cannot scrape the Instagram until you know which one.
- **Social before Images**: Images collects posts from the profile Social attached.
- **Description before Vectors**: Vectors embeds what Description wrote.

Reordering costs correctness, not speed: the Resolver picks the wrong account and every later step enriches a different business. Reviews is the one step with slack (only Description needs it), so it runs beside Social; both are Apify gathers.

## What stops a run

The test is *could not know* versus *there was nothing to know*. A run stops, writes nothing and puts the place back when:

- Details fails (Google did not answer usably);
- Google reports the listing `CLOSED_PERMANENTLY` (the stop records it and stamps Details failed);
- no description can be had (Google has no summary and none could be written from the facts).

Past Details, Render degrades rather than halts: a Scout, Firecrawl, Resolver or Sync failure is stamped failed and the profile still lands. Absence is a result: no Instagram, no Facebook, no link found means the step ran and found nothing, and it counts as done. A place with no socials can reach 8 on [the completeness meter](ladder-completeness-meter.md).
