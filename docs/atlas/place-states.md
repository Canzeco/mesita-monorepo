# A4. The state of a place

The words are one list (`apps/web-admin/src/lib/state-vocabulary.ts`; the place facts in `packages/place-profile/src/lib/place-states.ts`), so both consoles say the same thing.

**Profile States** — what comes from Google or Mesita, independent facts in any combination: **Created · Pulsing · Enriching · Enriched · Premier · Disabled** on the place's Admin tab; Multiple Places adds **Deleted**.

- **Created** is the identity state: the row exists with its `google_place_id` (the wire key stays `seeded`).
- **Pulsing** is Google saying the business is operating (`business_status` OPERATIONAL), refreshed by every Enrich and every Fast Update. **Pulsing off disables the place:** when Google says CLOSED_TEMPORARILY or CLOSED_PERMANENTLY, the trigger `pulsing_off_disables_the_place` sets `places.status` from `active` to `paused`, whichever writer set it, and a row inserted after a closed profile starts paused. It is one way: Google saying OPERATIONAL again never re-enables; Enable is the operator's.
- **Enriching** is a live run; **Enriched** means an Enrich run completed (`place_enrichment.enriched_at` set). They are independent. **Created is not Enriched:** Create builds a basic profile with `content_state = 'ready'` (it can be shown) and never enriches. `enriched_at` is written only by Render's one Enrich write (`internal-enricher-place-write`).
- **Premier** is the one mark, and it is paid: `places.premier_tier` 0 · 1 · 2 (read Off · Pro · Max), written by trigger and the recompute cron (`place_premier_recompute`) as the higher of `place_manual_premier` and the place's live `premier_subscriptions` row with its operator `tier_override` (`20270128210100_premier_tier_from_subscriptions.sql`, made time-bound by `20270128248000_premier_tier_time_bound.sql`), never by hand. It never verifies the place ([Discovery › Premier](../discovery/premier.md)).
- **Disabled** is the operator's off switch: `places.status` is not `active`, so no guest surface resolves the place. Guest reads apply `places_select_public_visible` (status `active`); service-role reads of guest data apply the same filter by hand (`guestVisible`). The buttons are Disable / Enable, on Multiple Places (`admin-place-listed-set`) and on the place's Admin tab (`business-place-listed-set`): Disable writes `paused`; Enable on a deleted place answers 409.
- **Deleted** is `places.status = archived`, written by `admin-place-delete` from Multiple Places › Mesita Delete. One SQL function, `place_archive` (service role only), takes the place lock that `place_invite_accept` takes (`hashtext('place_verification:'||id)`), then archives the place and revokes its team and its open invites in one transaction, so an invite accepted at the same moment cannot leave a live editor (MESITA-6617); the EF then turns the voucher and pay switches off (`closeArchivedPlace`). Deleting an archived place writes no status and logs no second event but runs the close again, so a retry finishes it. No console button undoes it.

**Place States** — what the business decides, read-only beside Profile States: **Owned · Stripe Account · Reservations · Credit Account · Pay Bill · Vouchers** (`PLACE_STATE_ROWS`). The Reservations switch itself lives on Business › Reservations and writes only `reservations_enabled`. A failed read shows "?", never a false no.

**Links Found** — yes or no per source: Google · Instagram · Facebook (the resolved flags `google_found`, `instagram_found`, `facebook_found`) · Foursquare (linked by Foursquare's own search) · Uber Eats · OpenTable · Website · WhatsApp (a link is stored). Stars, review snippets and follower counts are display, never a state, and nothing gates on the flags.

**Views feed auto-enrich.** Unique viewed events (one per signed-in member per place) flow through `consumer-activity-track` → `place_request_apply` and drive the view schedule ([when it runs](../create-enrich-edit/when-it-runs.md)). The counter is not a state. `business-place-get` answers `profile_stats` (unique members who viewed and saved); the counts show on Business › Views.

**Discovery has no ready gate.** A created place shows by name, on the Map and in Places, ranked like any other place, and enriches by itself once enough different guests have viewed it. No Enrich run makes it Premier.

**Who writes the words.** The Description step owns the Mesita words: tags, families, Presentation, zone, the Mesita name (`places.name`, only through `_shared/places/place-name-door.ts`; an operator's name is never overwritten) and the Semantic Summary (`embedding_source_text`). Embedding is embed-only: one vector of the Semantic Summary, re-embedded on every run ([the ladder](../create-enrich-edit/ladder.md)).

**The nine functions** (0 Seed … 8 Vectors) are a completeness meter, not states: Create runs 0, 1, 7, 8 and Enrich runs 1–8 in one Render task.

**History.** Selected (the operator's own mark) and Boost were retired on 2026-10-27 (MESITA-2925) for Premier; `places.selected` is dropped. Premier's levels read 2X · 5X until MESITA-6389 named them Pro · Max. Requested left admin with the guest vote (MESITA-2642).
