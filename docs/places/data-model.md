# The data model

Mesita stores its data in Postgres (Supabase), but it models each thing a person would name (a place, a guest, a reservation) as one **aggregate**: a group of rows that is written together, through one door, and read as one document. This page explains that rule and lays out the place aggregate table by table, with the tables around it. Other aggregates (guests, money, reservations) are documented in their own folders.

## The rules

1. **One aggregate, one boundary.** An aggregate is the unit of consistency. A write that must be atomic stays inside one aggregate, or at most a few rows in one SQL function.
2. **Shape for the read.** The place record that lists and cards read stays light. Heavy material (the stored Google reviews, popular times, the 1536-dimension embedding) sits in columns that browse reads never select.
3. **Mesita's keys never change.** A place is its `places.id`; every ticket, credit, like and link hangs from it. `google_place_id` is a link to Google's listing, and Google may change it: the place keeps every ID it has had ([below](#the-google-id-and-its-history)).
4. **One door, with a validator.** Each aggregate has a runtime validator in `_shared/` and one write function every caller uses. The validator re-checks the stored shape Postgres would reject (types, ranges, enums), so a bad patch never reaches the database. Derived fields are written by the door or by triggers, never by hand.
5. **Nothing with history is hard-deleted.** Deletion is a status (below).

## The place aggregate

A place is one record in five tables, split by who writes them. The four child tables are 1:1 with `places` and are created with it by the trigger `places_children_init`.

| Table | What it holds | Who writes it |
|---|---|---|
| `places` | slug, `status`, `content_status`, `business_status`, currency, the name (a copy of Google's), location, zone, category and label, `family_keys`, `tags`, Presentation, photos, profile picture, menus and `products`, phone, hours, the links, `premier_tier` | Mesita, the owner, staff; triggers for name, category and Premier |
| `place_google` | `google_place_id`, `google_name`, stars, review count, `google_reviews`, `google_source_types` and `google_types`, `google_tags`, address, Maps link, popular times, `google_found` | Create, Fast Update, the Enricher |
| `place_foursquare` | the matched venue, its popularity and details | the Enricher |
| `place_enrichment` | `enrichment` (the run meter), `enrichment_sources` (diagnostics, pins and operator marks), `enriched_at`, `embedding` and `embedding_source_text`, Visiting hours and their weights, follower counts, `instagram_found`, `facebook_found`, `source_sync` | the Enricher and Sync |
| `place_settings` | the owner's switches: reservations, the reservation channel and target, prepay and payments | the owner through Business; staff |

**The write door** is `writePlace` in `_shared/places/place-doc.ts`. A caller hands it one patch with any mix of columns; it validates the patch (`validateProfilePatch` in `place-patch-validate.ts`, against the closed key sets of `place-row-shape.ts`) and splits it by table (`PLACE_COLUMN_TABLE` in `place-column-table.ts`). Those three modules are pure; every write stays in `place-doc.ts`. It refuses `google_place_id` in an update (the ID has [its own door](#the-google-id-and-its-history)), and a guard test refuses any other code that writes `name`.

### The Google ID and its history

`place_google.google_place_id` is the place's current Google Place ID. `place_google_ids` holds every ID the place has had, one row per ID, with when it was retired and who brought it (`create`, `google`, `search` or `staff`). An ID belongs to one Mesita place until staff release it, and a place may go back to one it had. The trigger `place_google_id_history_trg` writes the history on every change.

The ID changes only through the SQL function `place_google_id_change`, called from `_shared/places/google-ids.ts`. It compares the ID the caller read, so a late caller changes nothing, and it never merges two places: an ID another place has answers `taken`, and none changes while a Rebuild runs (`enriching`). Two things only staff may do: take an ID from a duplicate that is disabled or deleted, which is left with no listing, and forget a past ID that was never the place's (`place_google_id_release`). `place_google_checks` (one row per place) holds when Google last confirmed the ID and, when staff must look, why: `gone`, `moved` or `taken`; `place_google_check_write` writes it only while the place still has the ID that was checked. How an ID is found again is [Fast Update](../updation/fast-update.md#when-google-changes-the-id).

Every lookup by a Google ID (Create, the paid add, Search, Discovery, the admin lists) goes through `findPlaceByGooglePlaceId` or `readByGoogleIds` in the same file, which read the history too, so an old ID still opens its place.

**The reader** is `readPlaces(client, "columns")` in `_shared/places/place-read.ts`. It embeds the child tables a query needs and returns flat rows. It computes two answers: `family_keys` (the stored list, else `['undefined']`) and `profile_photo` (the pick, else the first photo); `{ raw: true }` returns them as stored. Code and JSON say `state`, `content_state`, `business_state` and `boost_tier`; the door and the reader map them onto `status`, `content_status`, `business_status` and `premier_tier`. The reader takes only the code names and throws on any other, a database name or an alias (`state:status`) included; `_shared/guards/place-read-columns.test.ts` runs every select written at its call through it. No view stands over the five tables: every reader goes through `readPlaces`, and SQL functions read the tables by primary key.

**Who can read what.** `places` rows are visible to guests only when `status` is `active` (policy `places_select_public_visible`). `place_google`, `place_foursquare` and `place_enrichment` are Edge-Function-only: no client grant and no read policy. A guest-facing function reads them with the service role and `{ guestVisible: true }`, which applies the same `active` filter by hand. The payment switches are read and written only through Edge Functions.

## Tables around the place

These hang off a place by `place_id`, each behind its own Edge Functions:

- **Team:** `place_members` (owner, editors and viewers), `place_invites`, `place_join_requests`, `place_handovers` (an offer out or a Closing) and `place_owner_changes` ([Managers](../managers/README.md)); the owner is the owner seat, and no organization holds a place; `place_verification_requests` ([Verifications](../verifications/README.md)).
- **Enrichment history:** `place_enrichment_runs` (one row per run), `place_enrichment_events` (one row per step; no screen reads it) ([Enrichment](../enrichment/README.md)).
- **Guest activity:** `place_impressions` (a place's card on a screen, per hour; the screens' Views), `place_activity` (opens and saves; a guest's saved places are its `saved` rows), `place_creation_attempts` (the add-a-place preview meter) ([Creation](../creation/README.md), [Social](../social/README.md)).
- **Reports:** `reports` (guests saying it closed, is wrong or refused credits, and what the place reports about a guest) ([Reports](../admins/reports.md)).
- **Money:** `place_payment_accounts`, `place_payment_accounts_other` (the accounts being set up or replaced) and `stripe_connect_events` ([Stripe Connect](../stripe-connect/README.md)); `place_manual_premier` and `premier_refill_purchases` ([Premier](../premier/README.md)).
- **Audit:** `admin_operator_events`, one row per staff or owner edit, including the families re-pick's undo rows.
- **Vocabularies:** `catalog_membership`, `place_families`, `place_tags` and the one-row `place_categories` ([Families](../families/README.md)).

## Deletion

A place with history is never hard-deleted; references to it stay valid forever, which is what `on delete restrict` on reservations enforces. A place's deletion is its status: Delete (`admin-place-delete`) writes `archived`, Hide writes `paused` ([the state of a place](place-states.md)). Guests follow the same law with their own door ([Consumers](../consumers/README.md)).

## Atomic writes

Each multi-row write stays small and lives in one SQL function: archiving a place with its team (`place_archive`), the families re-pick's compare-and-write (`admin_repick_family_keys`) and the Premier recompute (`place_premier_recompute`). supabase-js has no multi-statement transactions, so anything that must be atomic is a SQL function.

The vector index, geographic queries for the Map, and pg_cron schedules are Postgres machinery outside this model.
