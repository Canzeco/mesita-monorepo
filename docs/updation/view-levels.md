# View levels

The three refresh levels — Fast Update, Deep Update and Deep Enrich — all run on one number: a place's **view count**. A view is a different signed-in guest opening the place's profile; each guest counts once per place, however often they open it. Each level has two numbers, **First after N views** and **Then every M views**, and runs at N, N+M, N+2M… N = 0 runs the level right after the place is created. The rules live in `supabase/supabase/functions/_shared/places/place-requests.ts`; the numbers are set on [the Updation page](updation-page.md) and stored in `app_config.enrichment_config`.

## Counting a view

The guest app reports `viewed` to `consumer-activity-track`, which calls `applyPlaceRequest` → the SQL function `place_request_apply`. It inserts one row per guest and place and returns the count and whether this view was new (`inserted`). Every view counts, Enriched or not. A place that is not listed (paused or archived) is 404 and counts nothing. A view does not stamp `places.updated_at`, so a view during an Enrich run cannot void its write. Business › Add and claim counts the adder as the place's first view.

## The schedule

`viewCycleDue({ count, firstAfter, every })`: due when the count equals N, or when it is past N and (count − N) is a multiple of M. M = 0 runs the level once. N = 0 is the create itself, so views then fire at M, 2M…

| Level | Keys | Runs on |
|---|---|---|
| Fast Update | `updateEnabled`, `updateFirstAfterViews`, `updateEveryViews` | every place |
| Deep Update | `reviewsUpdateEnabled`, `reviewsUpdateFirstAfterViews`, `reviewsUpdateEveryViews` | every place |
| Deep Enrich | `enrichRequestThreshold`, `enrichEveryViews` | places with no owner |

**On switches.** Fast Update and Deep Update each have one; a missing key reads on. Off, the level runs neither on views nor at create. Deep Enrich has none.

## What a view starts

On each view, in this order:

1. **Deep Enrich.** The first run catches up: any count at or past N (at least 1) on a never-enriched place that is not enriching (`shouldTriggerRequestEnrichment`). Repeats fire only on a new view landing on N + kM on an enriched place (`shouldTriggerRepeatEnrichment`; M = 0 means never again). The start is the same Render run admin Enrich starts, with trigger `on_visit`; an owned place is skipped silently; another guest's run holding the claim counts as enriching. A failed first Enrich is retried by views at most once per 6 hours and 3 times since the last success. The details are [when it runs](../enrichment/when-it-runs.md).
2. **Fast Update**, when switched on, the place has a Google Place ID, and the view is new and lands on its schedule (`shouldTriggerViewUpdate`). Never on the view that just started Enrich, never while the place is enriching or another guest's run holds the claim.
3. **Deep Update**, the same way on its own schedule.

Both Updates run in the background after the `viewed` answer, Enriched or not; a failure is logged and the view still counts. The answer carries `enriching` when this view started a run, another holds the claim, or the place was already generating; the guest app then shows the Enriching mark for that page view. Nothing polls.

## N = 0: at create

`createMinimalPlace` hands every new place to `_shared/places/updation-at-create.ts` past its response, on every create door (`updationAtCreate`, `runUpdationAtCreate`):

- **Deep Enrich at 0 wins**: it starts with trigger `on_create`, and then neither Update runs, so no Update lands mid-run. When it cannot start because the place has an owner, the zero-N Updates run instead.
- **Fast Update at 0** stamps itself from Create's own Google read instead of a second call ([Fast Update](fast-update.md)).
- **Deep Update at 0** runs the full Deep Update, which also builds the Visiting hours.

The create's answer says whether Deep Enrich started (`enrichment.enrichmentTriggered`). The DB CHECK allows Deep Enrich's N from 0 to 100; the page allows the Updates' N from 0 to 1,000 and every M from 0 to 1,000.

## By hand

Every level also runs from Multiple Places › Mesita Edit and from a place's Special actions card, whatever its count ([Edit](edit.md)). Admin Enrich never consults the count.
