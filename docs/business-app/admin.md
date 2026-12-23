# Admin

Admin (`/places/<id>/admin`) is a place's staff page inside Mesita Business: the last row of the menu, shown to Mesita staff only. Staff also reach it from the admin console's Places and Multiple Places ([Admins](../admins/README.md)). It shows the place's internal state and runs the writes only Mesita may make. It shows no amounts. The phone's Business side has the same page, the same sub-pages and the same words (`apps/mobile/business/src/features/business/screens/admin-screen.tsx`; the select in `admin/admin-tabs.tsx`, the cards in `admin/state-cards.tsx`, `admin/lifecycle-card.tsx` and `admin/google-id-card.tsx`; MESITA-7588).

## Who sees it

The data is staff-only at the source: `business-place-get` adds the internal fields (scores, prompts, enrichment detail) only for a super-admin and answers `scores: null` to owners and editors, and every door the page writes through refuses anyone else. An owner who opens the address is sent to Profile rather than a 404, so the menu does not forget their place. `/internal`, `/admin` and `/places/<id>/internal` redirect (to Places and to this page).

## Layout

Six sub-pages, one topic each (Pato, 2026-12-19, MESITA-7476), in the one bar inside the header ([The page header](page-header.md)), like Activity's and Payments' (MESITA-7260, MESITA-7676). Each has its address, `/places/<id>/admin/<view>`; `/admin` alone opens States.

They are sorted by the question staff asks (Pato, 2026-12-22, MESITA-7689; the order is `ADMIN_VIEWS` in `lib/routes.ts`): what the place is, what Mesita does to it, who runs it, then why it shows where it does and where its facts come from.

| Pill | Address | Cards |
|---|---|---|
| **States** | `/admin/status` · `/admin/lifecycle` | States, one list, then Metadata; and its Lifecycle (reads only) |
| **Actions** | `/admin/actions` | Special actions (the staff writes) |
| **Team** | `/admin/team` | Verification, Team. The pill carries the count of waiting requests |
| **Ranking** | `/admin/scores` | Scores, Vectors |
| **Rush** | `/admin/rush` | Rush table |
| **Sources** | `/admin/sources` | Google ID, Foursquare |

There is no Data sub-page: its Metadata is on States and its Vectors on Ranking, and `/admin/data` opens States.

Cards sit in one full-width column at every width (`AdminSection.tsx`, MESITA-6954; the page is `app/(console)/places/[id]/admin/AdminPage.tsx`). On the phone they are the same bar inside the header, and States' List and Lifecycle two pills under it. The page loads the place and the verification queue together. A state row's chip reads a word, an amount or a date (Live, On, Owned); **?** means the read failed and **…** means it is still reading, never a false no.

## Scores

How popular Mesita thinks the place is, by the numbers of Home's row, without Premier or distance: **Mesita popularity = Google popularity × Foursquare boost**, with every part on its own row. Read-only. Each row is explained in [Scores](scores.md).

## States

One card, one list (Pato, 2026-12-20, MESITA-7539: "i don't want two different lists"), read-only; the writes are Special actions. A value that failed to load shows "?", never a false no.

The list reads by box (Pato, 2026-12-22, MESITA-7691: "express that taxonomy and lifecycle somehow in the business console admin page"; `StatesByBox.tsx`). A place holds five boxes, each a titled group of rows: **Place, Profile, Team, Premier, Commerce**. Every row names its state and its kind beside it, says in one line what it means now, and carries a chip with the current value, black when it is the good or the reached one:

- a **life cycle** also draws every value it can take, in order, as pills under the row, the current one black;
- a **switch** reads On or Off;
- a **fact** reads its word, amount or date.

| Box | Rows |
|---|---|
| **Place** | Place (New · Live · Hidden · Deleted) · Google status · Reservations |
| **Profile** | Profile (Basic · Full) · Build (Idle · Running · Failed) · Built on |
| **Team** | Owner (Unclaimed · Claim pending · Owned) |
| **Premier** | Premier (Free · Premier) |
| **Commerce** | Commerce (None · Setup · Selling · Blocked) · Signed on · Stripe Account · Prepaid capacity · Pay Bill · Card pay · Small voucher · Big voucher · Bids, each product Off · Stopped · On |

The boxes, the words and the rules are one calculation, `placeBoxes` in `@mesita/place-profile`, which the phone runs from its generated copy; they are defined in [Place states](../places/place-states.md#states-by-box). A place Mesita closed reads Hidden: this page's read has no closure field. The admin console's tables say the same words (MESITA-7698), and add Closed, which only their read knows.

## Lifecycle

States has two sub-pages under a smaller row of pills, **List** (the list above) and **Lifecycle** (`/admin/lifecycle`, `LifecycleCards.tsx`; Pato, 2026-12-20, MESITA-7564). The States pill stays lit on both. Lifecycle draws the same facts as roads, one card: each road's steps in order, the step this place is on in black with a ring, the steps behind it filled, the ones ahead hollow, and the states off the road as dashed chips under it, filled when the place is there. The road's chip names where it is; "…" while reading and "?" when a read failed, and then no step is marked. It reads what the List reads (`use-place-state-reads.ts`), and follows [the place](../diagrams/place.md) and [Commerce account](../diagrams/commerce-account.md) diagrams.

The roads say the List's words (MESITA-7691).

- **The whole life**: Live, Owned, Signed, Stripe connected, Selling; the place stands on the furthest step it has reached with every step before it. New is off the road, secondary (Pato, 2026-12-20, MESITA-7574), with Hidden, Closed and Deleted; Closed has no field on this page, so a closed place reads Hidden. **Build running** is lit beside the step while a build runs on a live place, since a place can be live and building at once.
- **Owner**: Unclaimed, Claim pending, Owned.
- **Stripe Account**: None, Onboarding, In review, Connected. Off the road: Action needed, Payouts paused, Restricted, New owner.
- **Commerce**: None, Setup, Selling. Off the road: Blocked (set up, and a new owner, the guarantor, Mesita's pause or full Prepaid capacity stops the sale) and Terminated (built and off). A signed account that does not sell says why under the road's name.
- **Premier**: Free, Premier.

## Special actions

The five staff writes, one button each (`SpecialActionsCard.tsx`). Each shows its result under its row.

- **Enrich**: the whole Enricher run, `business-place-enrich`: links, reviews, photos and the presentation; it replaces what it finds. Confirmed first. See [Enrichment](../enrichment/README.md).
- **Fast Update**: Google's facts, `business-place-google-update`: the name, hours, address, links, stars and review count, and Google's business status. It never touches the photos or Mesita's own description and categories, and it keeps pinned fields. Each run also records the review count the Scores card's recent popularity is measured from. See [Fast Update](../updation/fast-update.md).
- **Deep Update**: `admin-place-reviews-reload`: Google stars, up to 100 Google reviews (through Apify), Instagram and Facebook followers, the Foursquare details and score, and the Rush table. See [Deep Update](../updation/deep-update.md).
- **Show** and **Hide**: whether guests see the place, `business-place-listed-set`; they move the Place state between Live and Hidden and read Enable and Disable until MESITA-7698 (`PLACE_VERB`). Two actions, a row and a button each, never one toggle (MESITA-7464): both always press, and one already true says so. Hide is confirmed, hides the place at once and deletes nothing.

Fast and Deep Update also run by themselves every N opens, Deep far less often, as set in the admin console; a Profile save that changes the Instagram or Facebook link starts a Deep Update too. How updates work is [Updation](../updation/README.md).

## Google ID

The Google listing the place is tied to (`GoogleIdCard.tsx`; `google-id-card.tsx` on the phone): the current Google Place ID with a link to Google Maps, when Google last confirmed it, and the IDs it had before. When Google changed the ID and Mesita could not tell by itself, a red line says why: Google no longer knows it, the business moved to another listing, or the new ID already belongs to another Mesita place. The card asks for nothing while the ID is healthy (Pato, 2026-12-22, MESITA-7715): **New ID** (filled in with Google's when it names one) and **Use this ID** show only with a red line, a named ID or no ID, or after **Change ID**. They set it (`business-place-google-id-set`): Google must know the ID and not call it permanently closed, no other place may have it unless that place is a disabled duplicate, which then loses it, and no Rebuild may be running. A Fast Update then runs under the new ID. **Forget**, beside a past ID and confirmed first, takes out one that was never this place's, so the business it belongs to can be added. Each try is recorded in `admin_operator_events`. How Mesita changes an ID by itself is [Fast Update](../updation/fast-update.md#when-google-changes-the-id).

## Foursquare

What Foursquare says about the linked venue (`FoursquareCard.tsx`), all from one Places API read at match or Deep Update time (`place_profiles.foursquare_details`). The subtitle says when it was read, "Linked; details not read yet." or "Not linked to Foursquare yet." Once read it shows the **Popularity** (0 to 1, from real visits against places nearby; it feeds the Foursquare boost in [Scores](scores.md)), Foursquare users' rating out of 10 and the tips and photos counts, and **Open on Foursquare**. A linked place with no details says a Deep Update reads them. Busy hours never come from Foursquare.

## Rush table

When guests come, hour by hour (`VisitingHoursCard.tsx`); not opening hours. Every place has 1,680 Rush units a week (168 hours × 10), all on its open hours. **What method?** marks where the shape came from: **Google** (measured: real visits from Google Maps Popular Times) or **LLM** (guessed from the place's profile), with the date. With neither, every open hour holds the same. The grid is Monday to Sunday by hour; a dash is a closed hour, and what Google or the model saw there is moved onto open hours. The table is built at creation and on every Deep Update; Discovery's Timing reads it ([The score](../discovery/the-score.md#timing)). A place with no opening hours reads as closed all the time.

## Verification

The place's waiting claim requests and reports from the claim window, with a count (`business-verifications-list`). Each request shows the name with a role box, the date asked, the contact, a WhatsApp link and the guest's note, then a note back and **Approve** / **Reject** (`business-verification-decide`). With none: "No requests waiting." A failed read is an inline alert with Try again. How claims are proved is [Verifications](../verifications/README.md).

## Team

The place's Team card (`components/team/TeamCard.tsx`): the owner, the members with their roles and the open invites, plus staff's **Make owner** (hands the place over) and **Revoke** of the owner (`business-verification-decide` with `revoke`; a named member, else the oldest live editor, else the oldest viewer, is promoted). For staff its subtitle reads "Mesita staff. Editors change the profile, viewers only look; the owner runs the team." See [Managers](../managers/README.md).

## Vectors

The place's one vector, the **Semantic Summary** (`EmbeddingCard` in `AdminSection.tsx`): a short text purpose-built for semantic search (`places.embedding_source_text`; name, category, area, address, price level and the description), shown with its word count against its 60-word ceiling. It is not the presentation guests read. Under it, the first 24 numbers of the vector (`places.embedding`) and the model, `text-embedding-3-small`, 1,536 dimensions, fixed. The summary and vector are written at creation and whenever the profile changes. Discovery's semantic search reads them ([Discovery](../discovery/README.md)).

## Metadata

The place's **UID** (with Copy), **Created at** and **Updated at**, in UTC. Updated at carries **by Enricher (AI)** when the last write landed within 90 seconds of the last Enrich, else **by human**: there is no updated-by column, so this is an inference.
