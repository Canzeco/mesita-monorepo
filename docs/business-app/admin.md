# Admin

Admin (`/places/<id>/admin`) is a place's staff page inside Mesita Business: the last row of the menu, shown to Mesita staff only. Staff also reach it from the admin console's Places and Multiple Places ([Admins](../admins/README.md)). It shows the place's internal state and runs the writes only Mesita may make. It shows no amounts. The phone's Business side has the same page (`apps/mobile/business/src/features/business/screens/admin-screen.tsx`, cards in `admin/state-cards.tsx` and `admin/google-id-card.tsx`) with the same words.

## Who sees it

The data is staff-only at the source: `business-place-get` adds the internal fields (scores, prompts, enrichment detail) only for a super-admin and answers `scores: null` to owners and editors, and every door the page writes through refuses anyone else. An owner who opens the address is sent to Profile rather than a 404, so the menu does not forget their place. `/internal`, `/admin` and `/places/<id>/internal` redirect (to Places and to this page).

## Layout

Seven sub-pages, one topic each (Pato, 2026-12-19, MESITA-7476), a row of pills like Activity's and Commerce's, a select on narrow screens (`AdminTabs.tsx`, MESITA-7260). Each has its address, `/places/<id>/admin/<view>`; `/admin` alone opens Ranking.

| Pill | Address | Cards |
|---|---|---|
| **Ranking** | `/admin/scores` | Scores |
| **Rush** | `/admin/rush` | Rush table |
| **States** | `/admin/status` | Profile States, Place States (reads only) |
| **Actions** | `/admin/actions` | Special actions (the staff writes) |
| **Sources** | `/admin/sources` | Links Found, Google ID, Foursquare |
| **Team** | `/admin/team` | Verification, Team. The pill carries the count of waiting requests |
| **Data** | `/admin/data` | Vectors, Metadata |

Cards sit in one full-width column at every width (`AdminSection.tsx`, MESITA-6954; the page is `app/(console)/places/[id]/admin/AdminPage.tsx`). The phone keeps them on one page. The page loads the place and the verification queue together. A state row's chip reads **true** or **false** (or a word such as On, Off, Owned); **?** means the read failed and **…** means it is still reading, never a false no.

## Scores

How popular Mesita thinks the place is, by the numbers of Home's row, without Premier or distance: **Mesita popularity = Google popularity × Foursquare boost**, with every part on its own row. Read-only. Each row is explained in [Scores](scores.md).

## Profile States

What Google and Mesita say about the place's profile (`StateCard.tsx`). Read-only; the writes are Special actions.

- **Created**: the row carries Google's place id (`google_place_id`), so the pipeline has something to start from. False means nothing can build the place until one lands.
- **Pulsing**: Google's own word on the business, `business_state`, with the day Mesita last heard it. OPERATIONAL is true ("Open and trading"); CLOSED_TEMPORARILY and CLOSED_PERMANENTLY are false, and a closed status disables the place on Mesita by trigger. Google saying OPERATIONAL again does not re-enable it; Enable is staff's. A Fast Update refreshes it.
- **Enriched**: a build completed (`enriched_at`, with its date): Create's own, or a later Rebuild. False means the place is live on Create's quick profile because its first build failed; its next click retries.
- **Premier**: the paid plan, from `places.boost_tier`; the chip is Off or the plan. Guests buy it from the place's ⋯ menu; see [Premier](../premier/README.md).
- **Disabled**: guests cannot reach the place. True when `places.state` is not `active`: no guest surface resolves it and it leaves the discovery pool. False reads "Enabled — on every consumer surface, and in the discovery pool."

Created, Pulsing and Disabled are defined in [Place states](../places/place-states.md).

## Place States

What the business decides (`PlaceStatesCard.tsx`). Read-only. The names and the calculation are `PLACE_STATE_ROWS` and `moneyPlaceStates` in `@mesita/place-profile`, so this card and the admin console's tables never differ. Each word is defined in [Place states](../places/place-states.md).

- **Owned**: Owned (a live owner seat, named in the line), Claim pending (a claim Mesita has not decided) or Unclaimed.
- **Stripe Account**: None, Onboarding, In review, Connected, Action needed, Payouts paused, Restricted or New owner, each with its line. Pay Bill and Vouchers need one; see [Stripe Connect](../stripe-connect/README.md).
- **Reservations**: On when the place takes bookings through Mesita.
- **Commerce account**: Signed or Not signed: the owner's agreement with Mesita to sell prepaid balance, separate from Stripe; see [Balance limit](../credit-lines/README.md).
- **Pay Bill**: On when guests can pay their bill here with Mesita: the owner's switch is on and Mesita has not paused it. How a bill is paid is [Pay bill](../pay-bill/README.md).
- **Vouchers**: On when guests can buy vouchers here now: at least one voucher switched on, Mesita has not paused them, and the Stripe Account takes cards; see [Vouchers](../vouchers/README.md).

## Special actions

The five staff writes, one button each, under "What Mesita runs on this place." (`SpecialActionsCard.tsx`). Each shows its result under its row.

- **Enrich**: the whole Enricher run, `business-place-enrich`: links, reviews, photos and the presentation; it replaces what it finds. Confirmed first. See [Enrichment](../enrichment/README.md).
- **Fast Update**: Google's facts, `business-place-google-update`: the name, hours, address, links, stars and review count, and Google's business status. It never touches the photos or Mesita's own description and categories, and it keeps pinned fields. Each run also records the review count the Scores card's recent popularity is measured from. See [Fast Update](../updation/fast-update.md).
- **Deep Update**: `admin-place-reviews-reload`: Google stars, up to 100 Google reviews (through Apify), Instagram and Facebook followers, the Foursquare details and score, and the Rush table. See [Deep Update](../updation/deep-update.md).
- **Enable** and **Disable**: whether guests see the place, `business-place-listed-set`. Two actions, a row and a button each, never one toggle (MESITA-7464): both always press, and one already true says so. Disable is confirmed, hides the place at once and deletes nothing.

Fast and Deep Update also run by themselves every N clicks, Deep far less often, as set in the admin console; a Profile save that changes the Instagram or Facebook link starts a Deep Update too. How updates work is [Updation](../updation/README.md).

## Links Found

One row per source, true when the place has it (`LinksFoundCard.tsx`): **Google, Instagram, Facebook** read the resolved flags (`google_found`, `instagram_found`, `facebook_found`); **Foursquare** is true once the place is linked to a venue by Foursquare's own search; **Uber Eats, OpenTable, Website, WhatsApp** are true when the link is stored. Stars and follower counts are not here.

## Google ID

The Google listing the place is tied to (`GoogleIdCard.tsx`; `google-id-card.tsx` on the phone): the current Google Place ID with a link to Google Maps, when Google last confirmed it, and the IDs it had before. When Google changed the ID and Mesita could not tell by itself, a red line says why: Google no longer knows it, the business moved to another listing, or the new ID already belongs to another Mesita place. **New ID** (filled in with Google's when it names one) and **Use this ID** set it (`business-place-google-id-set`): Google must know the ID and not call it permanently closed, no other place may have it unless that place is a disabled duplicate, which then loses it, and no Rebuild may be running. A Fast Update then runs under the new ID. **Forget**, beside a past ID and confirmed first, takes out one that was never this place's, so the business it belongs to can be added. Each try is recorded in `admin_operator_events`. How Mesita changes an ID by itself is [Fast Update](../updation/fast-update.md#when-google-changes-the-id).

## Foursquare

What Foursquare says about the linked venue (`FoursquareCard.tsx`), all from one Places API read at match or Deep Update time (`place_profiles.foursquare_details`). The subtitle says when it was read, "Linked; details not read yet." or "Not linked to Foursquare yet." Once read it shows the **Popularity** (0 to 1, from real visits against places nearby; it feeds the Foursquare boost in [Scores](scores.md)), Foursquare users' rating out of 10 and the tips and photos counts, and **Open on Foursquare**. A linked place with no details says a Deep Update reads them. Busy hours never come from Foursquare.

## Rush table

When guests come, hour by hour (`VisitingHoursCard.tsx`); not opening hours. Every place has 1,680 Rush units a week (168 hours × 10), all on its open hours. **What method?** marks where the shape came from: **Google** (measured: real visits from Google Maps Popular Times) or **LLM** (guessed from the place's profile), with the date. With neither, every open hour holds the same. The grid is Monday to Sunday by hour; a dash is a closed hour, and what Google or the model saw there is moved onto open hours. The table is built at creation and on every Deep Update; Discovery's Timing reads it ([The score](../discovery/the-score.md#timing)). A place with no opening hours reads as closed all the time.

## Verification

The place's waiting claim requests and reports from the claim window, with a count (`business-verifications-list`). Each request shows the name with a role box, the date asked, the contact, a WhatsApp link and the guest's note, then a note back and **Approve** / **Reject** (`business-verification-decide`). With none: "No requests waiting." A failed read is an inline alert with Try again. How claims are proved is [Verifications](../verifications/README.md).

## Team

The Organization page's Team card (`components/team/TeamCard.tsx`), to read for this one place: the owner, the members with their roles and the open invites, plus staff's **Make owner** (hands the place over) and **Revoke** of the owner (`business-verification-decide` with `revoke`; a named member, else the oldest live editor, else the oldest viewer, is promoted). For staff its subtitle reads "Mesita staff. Editors change the profile, viewers only look; the owner runs the team." See [Managers](../managers/README.md).

## Vectors

The place's one vector, the **Semantic Summary** (`EmbeddingCard` in `AdminSection.tsx`): a short text purpose-built for semantic search (`places.embedding_source_text`; name, category, area, address, price level and the description), shown with its word count against its 60-word ceiling. It is not the presentation guests read. Under it, the first 24 numbers of the vector (`places.embedding`) and the model, `text-embedding-3-small`, 1,536 dimensions, fixed. The summary and vector are written at creation and whenever the profile changes. Discovery's semantic search reads them ([Discovery](../discovery/README.md)).

## Metadata

The place's **UID** (with Copy), **Created at** and **Updated at**, in UTC. Updated at carries **by Enricher (AI)** when the last write landed within 90 seconds of the last Enrich, else **by human**: there is no updated-by column, so this is an inference.
