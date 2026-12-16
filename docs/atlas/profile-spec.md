# What a profile carries and who writes it

A place profile is a set of fields, and every field has one owner: Google, the Enricher, a person (the place's team or Mesita staff), or the machine. This page is the **who-can-edit matrix**. It is binding: a change to who may write a place field changes the code path and this page in the same PR. Every human edit goes through one Edge Function, `business-place-update` ([where a profile is managed](profile-management.md)).

## The groups

**Google's facts.** Google name, Google price, Google categories, address and location keys, the Google Maps link, timezone, stars and review count. Create seeds them, and every Enrich and every Fast Update writes them again from Google.

- **The name is Google's.** A place has one name, `place_google.google_name`. `places.name` is a copy of it, kept because every surface reads that column: a trigger copies each new Google name into `places.name`, and a blank Google name keeps the last one, so a place is never nameless (`20270131010000_one_name_is_googles.sql`). Nobody edits the name: not the owner, not an operator, not the Enricher. `business-place-update` accepts a sent `name` and drops it, because an older phone build may still send one.
- **Google Maps is locked.** Every place has a Google Place ID, and Create seeds `google_maps_url` from it. `google_place_id` is the place's link to its Google listing: Create writes it, the write door refuses it in any update, and it changes only through [its own door](data-model.md#the-google-id-and-its-history).
- **Location** is never produced by a model. The Location card shows Google's own keys (Place ID, address) and the read-only Mesita Zone.
- **Price** is Google's `price_level`, 1 to 4, held by a database check. Nobody types it.
- **Google categories** are Google's types, kept to the allowed list, the first one shown. Nobody edits them: `business-place-update` answers 400 `read_only_field` for `category`, `category_label`, `google_types` or `google_source_types` ([Google categories](../families/google-categories.md)).

**Hours** start as Google's but take corrections: a saved edit pins them (below).

**The Mesita words.** Presentation (`description`), Mesita families (`family_keys`) and Mesita tags (`tags`). The Description step infers all three on Create and on every Enrich. People may edit them on Profile › Basics. Families and tags are explained in [Families](../families/README.md); Presentation's rules are in [field rules](field-rules.md).

**The gallery and the profile picture.** Enrich ranks the gallery; the place may replace it. Their rules are in [the gallery](gallery-and-photos.md).

**Phone, links and reservations.** Phone, website, Instagram, Facebook, WhatsApp, OpenTable, Uber Eats and the reservation channel. The Enricher finds them; people correct them, and a correction pins.

**Menus** are manual. The Enricher never writes them ([field rules](field-rules.md)).

**Signals** are machine-only: `google_found`, `instagram_found`, `facebook_found`, Google stars and review count, Instagram and Facebook follower counts. Nobody types them, and nothing gates on them. Saving a new Instagram or Facebook link refreshes them in the background.

**Lifecycle fields** are never typed on a form: `status` (Enable, Disable, Delete), `business_status` (Google), `premier_tier` (a trigger) and `content_state` (the pipeline). See [the state of a place](place-states.md).

## Basics, row by row

Profile › Basics shows six rows in this order, on the web (`apps/web-business/src/components/place-manage/sections/PlaceSection.tsx`) and on the phone (`apps/mobile/business/src/features/business/screens/profile-screen.tsx`):

1. Google name: read-only.
2. Google price: read-only.
3. Google category: the main one, read-only.
4. Mesita families: editable.
5. Mesita presentation: editable, with a character count.
6. Mesita tags: editable.

## Two ways an edit sticks

**Operator-owned fields** (`_shared/places/operator-fields.ts`). Presentation, tags, families and the gallery are fields the Enricher would otherwise rewrite on every run. A saved edit records the field in `place_enrichment.enrichment_sources.operator_fields`, and every Enrich writes around a marked field. The mark never expires. The row then reads "Enrich keeps it" beside a **Reset**, which sends `reset_fields` and clears the mark, so the next Enrich infers that field again. A cleared Presentation or a cleared gallery is also marked, because the owner emptied it on purpose. A cleared tag or family list marks nothing, so Enrich may fill it again. An owner's edit sticks exactly like a staff edit.

**Pinned corrections** (`_shared/enrich/enrich-corrections.ts`, `_shared/places/field-correction-writer.ts`). The correctable fields are hours, phone, the reservation channel and target, website, Instagram, Facebook, WhatsApp, OpenTable, Uber Eats, address and `closes_at` (`CORRECTABLE_FIELD_COLUMNS`). Every console save that touches one writes a pin. A pin from the place's team (`business`) never expires. A pin from Mesita staff (`admin`) lasts 90 days; after that the next Enrich copies its source again. Enrich, Fast Update and Deep Update obey live pins.

## Who may send what

`business-place-update` runs the shared save `_shared/places/place-update-apply.ts`.

- **The place's owner and editors** write only `OWNER_WRITABLE_FIELDS`: Presentation, hours, phone, the links, tags, families, menus (`products`, `menu_pdf_url`, `menu_pdf_name`), photos, the profile picture, `reset_fields`, the Reservations switch and the reservation number. Any other key refuses the whole save with 400 `not_owner_field`.
- **A viewer** (a team member with the `viewer` role) changes nothing: 403 `viewer_only`.
- **A Mesita super-admin** writes every editable field through the same function.
- **Anyone else** gets 404.
- Every save also refuses the review fields Sync owns (400 `reviews_owned`) and a photo the place did not show or upload (400 `photo_not_ours`).

Fast Update (`admin-place-google-update`, `business-place-google-update`) refreshes Google's facts and `google_source_types`, keeps pins, never blanks a filled field, and never writes the name directly, the Presentation, the families, the tags, the gallery or the review list ([Updation](../updation/README.md)).
