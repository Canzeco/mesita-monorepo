# The state of a place

A place has no single status. It is a box that holds smaller boxes, and each state belongs to one of them. Mesita Business shows them that way on the place's Admin tab ([Admin](../business-app/admin.md#states), MESITA-7691), and the admin console's tables say the same words (MESITA-7698). Underneath sit three columns on `places`: `status` (active, paused, archived, building), `business_status` (Google's word) and `content_status`, the pipeline's flag, which code and JSON call `content_state`.

## States by box

Mesita Business reads one calculation, `placeBoxes` (`packages/place-profile/src/lib/place-boxes.ts`), copied byte for byte to the phone. The words are exported beside it (`PLACE_WORD`, `PROFILE_WORD`, `BUILD_RUNNING`, `PLACE_VERB`) and the admin console imports them. Every state is one of three kinds: a **life cycle** (one value at a time, out of a short ordered list), a **switch** (On or Off) or a **fact** (a word, an amount or a date). Only the words are new: stored names, wire keys and Edge Function names keep theirs.

| Box | State | Kind | Values | Read from |
|---|---|---|---|---|
| **Place** | Place | life cycle | New · Live · Hidden · Deleted | `places.status`: building · active · paused · archived |
| | Google status | fact | Trading · On break · Shut down · Unknown | `business_status` |
| | Reservations | switch | On · Off | `place_settings.reservations_enabled` |
| **Profile** | Profile | life cycle | Basic · Full | whether a build completed (`enriched_at`) |
| | Build | life cycle | Idle · Running · Failed | `content_state`: ready · generating · failed |
| | Built on | fact | a date, or Never | `enriched_at` |
| **Team** | Owner | life cycle | Unclaimed · Claim pending · Owned | the live owner seat and the waiting claims |
| **Premier** | Premier | life cycle | Free · Premier | `premier_tier` above 0 |
| **Commerce** | Commerce | life cycle | None · Setup · Selling · Blocked | the signature, `vouchers_on_sale`, `vouchers_paused` |
| | Signed on | fact | a date, or Not signed | the open account's signature |
| | Stripe Account | fact | the eight Stripe words below | what Stripe last reported |
| | Prepaid capacity | fact | an amount, or None | the room left under the place's Prepaid capacity |
| | Pay Bill · Card pay · Small voucher · Big voucher · Bids | life cycle, each | Off · Stopped · On | the owner's switch, then what stops it |

- **Hidden** covers three stored cases the page cannot tell apart: a person disabled the place, Google said it closed, or Mesita closed it (`places.closed_at` is not in this page's read).
- **Commerce** is None until the owner signs; Setup while Stripe, Prepaid capacity or a voucher is missing; Selling when a guest can buy; Blocked when a new owner, the guarantor, Mesita's pause or a full Prepaid capacity stops a place that was set up.
- A product is **Off** when its owner switched it off, **On** when a guest can use it now, and **Stopped** in between, with the reason on its line.

## The admin console's one word

Places and Multiple Places print one word for a place, the strongest first: **Deleted, Closed, New, Hidden, Build running, Live** (`placeWord`, `apps/web-admin/src/app/(app)/manage-multiple/list-rows.ts`), or **Not on Mesita**. They are the box words: New, Live, Hidden and Deleted are the Place life cycle, and Build running is the Build life cycle's Running on a place that is live. **Closed** is the one word only the admin console has: its read carries Mesita's closure stamp ([Closure](../closure/README.md)), so a closed place reads Closed there and Hidden in Mesita Business (MESITA-7372).

The search row answers six yes or no facts under the same words (`GENERAL_STATE_FACTS`, `apps/web-admin/src/lib/state-vocabulary.ts`). Their keys are the wire's and keep the older names.

| Key | Word | True when |
|---|---|---|
| `building` | New | `status = 'building'` |
| `pulsing` | Trading | `business_status = 'OPERATIONAL'`; Google's silence is unknown, never no |
| `enriching` | Build running | `content_state = 'generating'` on a place that is not new |
| `enriched` | Full | `place_enrichment.enriched_at` is set |
| `disabled` | Hidden | `status` is `paused` |
| `deleted` | Deleted | `status = 'archived'` |

## What moves each state

- **New.** The place's first build is running (`status = 'building'`, MESITA-6926): Create saved it hidden and the build publishes it when it ends ([Create](../creation/create.md)).
- **Google status.** Trading when Google says the business is operating (`business_status` = `OPERATIONAL`). Every build and every Fast Update refreshes it. **Google's closure hides the place:** when Google says `CLOSED_TEMPORARILY` (On break) or `CLOSED_PERMANENTLY` (Shut down), the trigger `pulsing_off_disables_the_place` turns `status` from `active` to `paused`, whoever wrote the closure, and a place inserted already closed starts paused. It is one way: Google saying `OPERATIONAL` again never shows the place. Show is a person's decision.
- **Build.** Running while `content_state = 'generating'` (wire key `enriching`); Failed when the last build died and none has completed.
- **Profile.** Full once a build has completed: `place_enrichment.enriched_at` is set (wire key `enriched`). Only Render's one write (`internal-enricher-place-write`) sets it. Basic on a live place means its first build failed and it shows Create's quick profile until an open's retry lands. Build and Profile are independent; a place can be Full with a build Running.
- **Premier.** The one paid mark: `places.premier_tier`, 0, 1 or 2; both consoles read Free or Premier. Only the SQL function `place_premier_recompute` writes it, from the place's one-time Premier purchases and its live subscription (with any operator override); a trigger and a cron call it, never a person. Premier never verifies a place ([Premier](../premier/README.md)).
- **Hidden.** `status` is `paused`, so no guest surface shows the place. Guest reads go through the policy `places_select_public_visible` (status `active`); service-role readers of guest data apply the same filter by hand (`guestVisible` in `_shared/places/place-read.ts`). **Hide** writes `paused` and **Show** writes `active`, from Multiple Places (`admin-place-listed-set`) or from the place's Admin tab (`business-place-listed-set`); the buttons read Enable and Disable until MESITA-7698. Show on a deleted place answers 409 `deleted`, and on a closed one 409 `place_closed`: a place Mesita closed (`places.closed_at`) stays `paused` until it is reopened ([Closing a place](../closure/closure.md)).
- **Deleted.** `status = 'archived'`, written only by `admin-place-delete` from Multiple Places › Delete. The SQL function `place_archive` (service role only) takes the same place lock that `place_invite_accept` takes, then archives the place and revokes its team and open invites in one transaction, so an invite accepted at the same moment cannot leave a live editor. The function then turns the place's voucher and pay switches off (`closeArchivedPlace`, `_shared/places/place-archive.ts`). Deleting an archived place again writes no status and logs no second event, but runs the close again, so a retry finishes a half-done delete. A place whose guests still hold live credit, in any of its Partner accounts, or whose terminated account is not settled refuses the delete (409 `credit_owed`), and so does one that ever signed the Partner agreement (409 `credit_account_signed`). No button undoes it. A place is never hard-deleted ([the data model](data-model.md)).

## content_state

`content_state` is the pipeline's own flag, with three values:

- `generating`: an Enrich run is under way. Starting a run writes it.
- `ready`: the profile can be shown. Create saves `ready` without enriching, and a finished Enrich writes `ready`.
- `failed`: a run died on a place that was never enriched.

**Created is not Enriched.** A created place is `ready` but has no `enriched_at`. When a run fails, Render reports the stop: a place that was enriched before goes back to `ready`; one that never finished goes to `failed` (`_shared/enrich/stop.ts`). The SQL function `place_enrichment_unstick` does the same for a place left `generating` for hours, timed from its newest run in `place_enrichment_runs`.

## What the business decides

The Team and Commerce boxes: **Owner** (Unclaimed, Claim pending, Owned), **Stripe Account** (None, Onboarding, In review, Connected, Action needed, Payouts paused, Restricted or New owner, from what Stripe last reported, [Stripe Connect](../stripe-connect/README.md)), **Reservations** (`place_settings.reservations_enabled`; the switch is on Business › Reservations), **Commerce** ([Partner accounts](../credit-lines/commerce-accounts.md)), **Pay Bill** ([Pay bill](../pay-bill/README.md)) and the vouchers ([Vouchers](../vouchers/README.md)). The admin console's tables print none of them: a place's full states are on its Admin page. The flat list of six rows they once shared (`PLACE_STATE_ROWS`) left with MESITA-7698.

A value that failed to load shows "?", never a false "no".

## Links found

The flags `google_found`, `instagram_found` and `facebook_found` say whether Enrich resolved each source. No page lists them (MESITA-7539: the links themselves are on Business › Profile › Links), and nothing gates on them. Stars, review snippets and follower counts are display, not states.

## Opens and auto-enrich

A signed-in guest opening a place sends one unique open per member per place through `consumer-activity-track`, which calls `place_request_apply`. Enough different viewers start an Enrich by themselves ([Enrichment](../enrichment/README.md)). The counter is not a state. `business-place-get` answers `profile_stats` (unique members who viewed and saved), shown on Business › Views & Opens.

**Discovery has no ready gate.** Once its first build ends, a place shows on the Map and in lists whether the build succeeded or not, ranked like any other place ([Discovery](../discovery/README.md)). No Enrich run makes a place Premier.
