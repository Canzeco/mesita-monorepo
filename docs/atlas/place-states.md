# The state of a place

A place has no single status. It carries a set of independent facts, shown on the place's Admin tab and in the admin lists, in two groups: **Profile States** (what Google or Mesita says about the profile) and **Place States** (what the business has decided). Underneath sit three columns on `places`: `status` (active, paused, archived), `business_status` (Google's word) and `content_status`, the pipeline's flag, which code and JSON call `content_state`. The words are one list so both consoles say the same thing: `apps/web-admin/src/lib/state-vocabulary.ts` and `apps/web-business/src/lib/state-vocabulary.ts` for Profile States, `packages/place-profile/src/lib/place-states.ts` for Place States.

## Profile States

Six facts, in any combination: **Created, Pulsing, Enriching, Enriched, Premier, Disabled**. Multiple Places adds a seventh, **Deleted**.

- **Created.** The row exists with its `google_place_id`. The wire key is still `seeded`.
- **Pulsing.** Google says the business is operating (`business_status` = `OPERATIONAL`). Every Enrich and every Fast Update refreshes it. **Pulsing off disables the place:** when Google says `CLOSED_TEMPORARILY` or `CLOSED_PERMANENTLY`, the trigger `pulsing_off_disables_the_place` turns `status` from `active` to `paused`, whoever wrote the closure, and a place inserted already closed starts paused. It is one way: Google saying `OPERATIONAL` again never re-enables the place. Enable is a person's decision.
- **Enriching.** An Enrich run is live: `content_state = 'generating'`.
- **Enriched.** An Enrich run has completed: `place_enrichment.enriched_at` is set. Only Render's one Enrich write (`internal-enricher-place-write`) sets it. Enriching and Enriched are independent; a place can be both.
- **Premier.** The one paid mark: `places.premier_tier`, 0, 1 or 2 (read Off, Pro, Max). Only the SQL function `place_premier_recompute` writes it, from the place's one-time Premier purchases and its live subscription (with any operator override); a trigger and a cron call it, never a person. Premier never verifies a place ([Premier](../premier/README.md)).
- **Disabled.** `status` is not `active`, so no guest surface shows the place. Guest reads go through the policy `places_select_public_visible` (status `active`); service-role readers of guest data apply the same filter by hand (`guestVisible` in `_shared/places/place-read.ts`). **Disable** writes `paused` and **Enable** writes `active`, from Multiple Places (`admin-place-listed-set`) or from the place's Admin tab (`business-place-listed-set`). Enable on a deleted place answers 409 `deleted`.
- **Deleted.** `status = 'archived'`, written only by `admin-place-delete` from Multiple Places › Mesita Delete. The SQL function `place_archive` (service role only) takes the same place lock that `place_invite_accept` takes, then archives the place and revokes its team and open invites in one transaction, so an invite accepted at the same moment cannot leave a live editor. The function then turns the place's voucher and pay switches off (`closeArchivedPlace`, `_shared/places/place-archive.ts`). Deleting an archived place again writes no status and logs no second event, but runs the close again, so a retry finishes a half-done delete. No button undoes it. A place is never hard-deleted ([the data model](data-model.md)).

## content_state

`content_state` is the pipeline's own flag, with three values:

- `generating`: an Enrich run is under way. Starting a run writes it.
- `ready`: the profile can be shown. Create saves `ready` without enriching, and a finished Enrich writes `ready`.
- `failed`: a run died on a place that was never enriched.

**Created is not Enriched.** A created place is `ready` but has no `enriched_at`. When a run fails, Render reports the stop: a place that was enriched before goes back to `ready`; one that never finished goes to `failed` (`_shared/enrich/stop.ts`). The SQL function `place_enrichment_unstick` does the same for a place left `generating` for hours, timed from its newest run in `place_enrichment_runs`.

## Place States

What the business decides, shown read-only beside Profile States, in this order (`PLACE_STATE_ROWS`):

- **Owned**: Owned (a live owner), Claim pending (a verification request waits) or Unclaimed.
- **Stripe Account**: None, Onboarding, In review, Connected, Action needed, Payouts paused or Restricted, from what Stripe last reported ([Stripe Connect](../stripe-connect/README.md)).
- **Reservations**: the place's switch, `place_settings.reservations_enabled`. The switch itself is on Business › Reservations.
- **Credit Account**: Signed or Not signed ([Credit lines](../credit-lines/README.md)).
- **Pay Bill**: the owner's switch for paying the bill at the table ([Pay bill](../pay-bill/README.md)).
- **Vouchers**: on when the place sells vouchers ([Vouchers](../vouchers/README.md)).

A value that failed to load shows "?", never a false "no".

## Links Found

Yes or no per source: Google, Instagram, Facebook (the flags `google_found`, `instagram_found`, `facebook_found`), Foursquare (linked by Foursquare's own search), and Uber Eats, OpenTable, Website and WhatsApp (a link is stored). Stars, review snippets and follower counts are display, not states, and nothing gates on these flags.

## Views and auto-enrich

A signed-in guest viewing a place sends one unique view per member per place through `consumer-activity-track`, which calls `place_request_apply`. Enough different viewers start an Enrich by themselves ([Enrichment](../enrichment/README.md)). The counter is not a state. `business-place-get` answers `profile_stats` (unique members who viewed and saved), shown on Business › Views.

**Discovery has no ready gate.** A created place shows by name, on the Map and in lists, ranked like any other place ([Discovery](../discovery/README.md)). No Enrich run makes a place Premier.
