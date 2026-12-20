# Click levels

The code, the settings keys and this file's name still say "view": a profile open is a **Click** on every screen since MESITA-7470, and Views there means the place's card was on a screen, which starts nothing here.

The three refresh levels — **Fast Update**, **Deep Update** and **Rebuild** — all run on one number: a place's **click count**. A click is a different signed-in guest opening the place's profile; each guest counts once per place, however often they open it. Each level has two numbers, **First after N clicks** and **Then every M clicks**, and runs at N, N+M, N+2M… N = 0 runs the level right after the place is created. The rules live in `supabase/supabase/functions/_shared/places/place-requests.ts`; the numbers are set on [the Updation page](updation-page.md) and stored in `app_config.enrichment_config`.

## Counting a click

The guest app reports `viewed` to `consumer-activity-track`, which calls `applyPlaceRequest` → the SQL function `place_request_apply`. It inserts one row per guest and place and returns the count and whether this click was new (`inserted`). Every click counts, Enriched or not. A place that is not listed (paused or archived) is 404 and counts nothing. A click does not stamp `places.updated_at`, so a click during an Enrich run cannot void its write. Business › Add and claim counts the adder as the place's first click.

## The schedule

`viewCycleDue({ count, firstAfter, every })`: due when the count equals N, or when it is past N and (count − N) is a multiple of M. M = 0 runs the level once. N = 0 is the create itself, so clicks then fire at M, 2M…

| Level | Keys | Runs on |
|---|---|---|
| Fast Update | `updateEnabled`, `updateFirstAfterViews`, `updateEveryViews` | every place |
| Deep Update | `reviewsUpdateEnabled`, `reviewsUpdateFirstAfterViews`, `reviewsUpdateEveryViews` | every place |
| Rebuild | `enrichEveryViews` (no first-after: the first build is Create's) | places with no owner |

**On switches.** Fast Update and Deep Update each have one; a missing key reads on. Off, the level runs neither on clicks nor at create. Rebuild has none.

## What a click starts

On each click, in this order:

1. **Rebuild.** A never-enriched place (its first build failed, so it went live on Create's quick profile) is retried by its next click (`shouldTriggerRequestEnrichment`, first-after fixed at 0, `FIRST_BUILD_AT_CREATE`). An enriched place rebuilds on a new click landing on k × M (`shouldTriggerRepeatEnrichment`; M = 0 means never). The start is the same Render run admin Rebuild starts, with trigger `on_visit`; an owned place is skipped silently; another guest's run holding the claim counts as running. The retry of a failed first build waits 6 hours between tries and stops after 3. The details are [when it runs](../enrichment/when-it-runs.md).
2. **Fast Update**, when switched on, the place has a Google Place ID, and the click is new and lands on its schedule (`shouldTriggerViewUpdate`). Never on the click that just started a Rebuild, never while the place is enriching or another guest's run holds the claim.
3. **Deep Update**, the same way on its own schedule.

Both Updates run in the background after the `viewed` answer, Enriched or not; a failure is logged and the click still counts. The answer still carries `enriching` when a run holds the place; no app shows it. Nothing polls.

## N = 0: at create

Create runs the first build itself ([Create](../creation/create.md)), so no Update runs at create while it builds. Only when the build could not start does `createMinimalPlace` hand the place to `_shared/places/updation-at-create.ts` (`updationAtCreate`, `runUpdationAtCreate`):

- **Fast Update at 0** stamps itself from Create's own Google read instead of a second call ([Fast Update](fast-update.md)).
- **Deep Update at 0** runs the full Deep Update, which also builds the Visiting hours.

The create's answer says whether the build is running (`enrichment.building`, and `place.state` `building`). The page allows the Updates' N from 0 to 1,000 and every M from 0 to 1,000.

Every level also runs from Multiple Places and from a place's Special actions card, whatever its count ([Edit](edit.md)). Admin Rebuild never consults the count.
