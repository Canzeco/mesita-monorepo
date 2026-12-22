# The state of a place

A place has no single status. It carries a set of independent facts, shown on the place's Admin tab as one list (MESITA-7539, [Admin](../business-app/admin.md#states)), of two kinds: **Profile States** (what Google or Mesita says about the profile) and **Place States** (what the business has decided). Underneath sit three columns on `places`: `status` (active, paused, archived, building), `business_status` (Google's word) and `content_status`, the pipeline's flag, which code and JSON call `content_state`. The words are one list so both consoles say the same thing: `apps/web-admin/src/lib/state-vocabulary.ts` and `apps/web-business/src/lib/state-vocabulary.ts` for Profile States, `packages/place-profile/src/lib/place-states.ts` for Place States.

## Profile States

Six facts, in any combination: **Building, Pulsing, Rebuilding, Built, Premier, Disabled**. Multiple Places adds a seventh, **Deleted**. **Closed** is Mesita's own stamp beside them ([Closure](../closure/README.md)). Places and Multiple Places print one word for a place, the strongest first (Deleted, Closed, Building, Disabled, Rebuilding, Live), so a closed place reads Closed (MESITA-7372); Multiple Places prints one state per place, and Closed is one of them.

- **Building.** The place's first build is running (`status = 'building'`, MESITA-6926): Create saved it hidden and the build publishes it when it ends ([Create](../creation/create.md)). True is the warning.
- **Pulsing.** Google says the business is operating (`business_status` = `OPERATIONAL`). Every build and every Fast Update refreshes it. **Pulsing off disables the place:** when Google says `CLOSED_TEMPORARILY` or `CLOSED_PERMANENTLY`, the trigger `pulsing_off_disables_the_place` turns `status` from `active` to `paused`, whoever wrote the closure, and a place inserted already closed starts paused. It is one way: Google saying `OPERATIONAL` again never re-enables the place. Enable is a person's decision.
- **Rebuilding.** A build is live: `content_state = 'generating'` (wire key `enriching`).
- **Built.** A build has completed: `place_enrichment.enriched_at` is set (wire key `enriched`). Only Render's one write (`internal-enricher-place-write`) sets it. False on a live place means its first build failed and it shows Create's quick profile until an open's retry lands. Rebuilding and Built are independent; a place can be both.
- **Premier.** The one paid mark: `places.premier_tier`, 0, 1 or 2 (`premierTierChip`: Admin and Mesita Business both read Off, Premier, Max; Max only for old Max days). Only the SQL function `place_premier_recompute` writes it, from the place's one-time Premier purchases and its live subscription (with any operator override); a trigger and a cron call it, never a person. Premier never verifies a place ([Premier](../premier/README.md)).
- **Disabled.** `status` is `paused` or `archived` (a building place reads Building, not Disabled), so no guest surface shows the place. Guest reads go through the policy `places_select_public_visible` (status `active`); service-role readers of guest data apply the same filter by hand (`guestVisible` in `_shared/places/place-read.ts`). **Disable** writes `paused` and **Enable** writes `active`, from Multiple Places (`admin-place-listed-set`) or from the place's Admin tab (`business-place-listed-set`). Enable on a deleted place answers 409 `deleted`, and on a closed one 409 `place_closed`: a place Mesita closed (`places.closed_at`) stays `paused` until it is reopened ([Closing a place](../closure/closure.md)).
- **Deleted.** `status = 'archived'`, written only by `admin-place-delete` from Multiple Places › Delete. The SQL function `place_archive` (service role only) takes the same place lock that `place_invite_accept` takes, then archives the place and revokes its team and open invites in one transaction, so an invite accepted at the same moment cannot leave a live editor. The function then turns the place's voucher and pay switches off (`closeArchivedPlace`, `_shared/places/place-archive.ts`). Deleting an archived place again writes no status and logs no second event, but runs the close again, so a retry finishes a half-done delete. A place whose guests still hold live credit, in any of its Commerce accounts, or whose terminated account is not settled refuses the delete (409 `credit_owed`), and so does one that ever signed a Commerce account (409 `credit_account_signed`). No button undoes it. A place is never hard-deleted ([the data model](data-model.md)).

## content_state

`content_state` is the pipeline's own flag, with three values:

- `generating`: an Enrich run is under way. Starting a run writes it.
- `ready`: the profile can be shown. Create saves `ready` without enriching, and a finished Enrich writes `ready`.
- `failed`: a run died on a place that was never enriched.

**Created is not Enriched.** A created place is `ready` but has no `enriched_at`. When a run fails, Render reports the stop: a place that was enriched before goes back to `ready`; one that never finished goes to `failed` (`_shared/enrich/stop.ts`). The SQL function `place_enrichment_unstick` does the same for a place left `generating` for hours, timed from its newest run in `place_enrichment_runs`.

## Place States

What the business decides, shown read-only beside Profile States, in this order (`PLACE_STATE_ROWS`):

- **Owned**: Owned (a live owner), Claim pending (a verification request waits) or Unclaimed.
- **Stripe Account**: None, Onboarding, In review, Connected, Action needed, Payouts paused, Restricted or New owner, from what Stripe last reported ([Stripe Connect](../stripe-connect/README.md)).
- **Reservations**: the place's switch, `place_settings.reservations_enabled`. The switch itself is on Business › Reservations.
- **Commerce**: Signed or Not signed: whether the agreement in the place's open Commerce account is signed. The row read Credit Account until MESITA-7372 ([Commerce accounts](../credit-lines/commerce-accounts.md)).
- **Pay Bill**: paying the bill at the table; always on for the owner, Mesita's switch aside ([Pay bill](../pay-bill/README.md)).
- **Vouchers**: on when the place sells vouchers ([Vouchers](../vouchers/README.md)).

These six are the admin console's columns. Mesita Business splits the money ones further: Pay Bill, Pay Bill by card, Small voucher, Big voucher and Bids, each On only when a guest can use it now.

A value that failed to load shows "?", never a false "no".

## Links found

The flags `google_found`, `instagram_found` and `facebook_found` say whether Enrich resolved each source. No page lists them (MESITA-7539: the links themselves are on Business › Profile › Links), and nothing gates on them. Stars, review snippets and follower counts are display, not states.

## Opens and auto-enrich

A signed-in guest opening a place sends one unique open per member per place through `consumer-activity-track`, which calls `place_request_apply`. Enough different viewers start an Enrich by themselves ([Enrichment](../enrichment/README.md)). The counter is not a state. `business-place-get` answers `profile_stats` (unique members who viewed and saved), shown on Business › Views & Opens.

**Discovery has no ready gate.** Once its first build ends, a place shows on the Map and in lists whether the build succeeded or not, ranked like any other place ([Discovery](../discovery/README.md)). No Enrich run makes a place Premier.
