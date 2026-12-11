# A3. Where a profile is managed

**One editor: the place's page in Mesita Business.** Admin's **Single Place** (`/manage-single`) finds a place by name or Google Place ID; opening it lands on that place's page in the Business console (`business.mesita.ai/places/[id]/…`), the same screens an owner uses, with the staff-only cards a super-admin sees. The page reads the profile through `business-place-get` only (the shared reader `_shared/places/place-overview.ts`): the place, the stored families (`familyStored`), the family options, the tag catalog, the field limits, `request_threshold` and `profile_stats`. It reads no `place_categories`: the Google category line shows the slug in words, so the read never fails on that table. It saves through `business-place-update` (the shared save `_shared/places/place-update-apply.ts`): a super-admin writes every editable field, an owner only the fields a guest reads.

- **Profile** holds Basics (Google name · Google price · Google category · Mesita families · Mesita presentation · Mesita tags; [the profile spec](profile-spec.md)), Location, Hours, Links, Photos, Profile picture and **Google Reviews** (`/reviews` redirects here). A save that changes the Instagram or Facebook link then runs Update Reviews in the background.
- **Admin** (staff) holds Scores, **Profile States**, **Place States**, **Special actions** (Enrich · Fast Update · Deep Update · Enable · Disable), **Links Found**, Foursquare, the Rush table, Verification, Team, Embedding and Metadata ([the state of a place](place-states.md)). There is no Enrichment card and no step ladder; the run's stamps stay in `place_enrichment_events`.

**Multiple Places** (`/manage-multiple`) is the bulk surface: Google Search · Mesita Search · Mesita Create · Mesita Edit (Fast Update, Deep Update, Deep Enrich, Enable, Disable) · Mesita Delete, then the Re-pick families card ([the four verbs](../creation/four-verbs.md)).

**Configurations › Atlas** (`/families`, read by `admin-families-get`) has four sections:

- **Limits** — a table of three fields × Create, Enrich and Max: families per place (max 7), Presentation length in characters (min 200, max 2000) and tags per place (max 20). They are stored as `createFamiliesMax`, `enrichFamiliesMax`, `createPresentationMaxChars`, `enrichPresentationMaxChars`, `createTagsMax`, `enrichTagsMax` on `app_config.enrichment_config` and saved through the `enricher` config section. Each limit binds twice: the Description prompt asks for at most N (Create's door in `_shared/places/create-door-profile.ts`, Enrich's synthesis in `_shared/enrich/enrich-synthesis.ts`, the families re-pick as Enrich), and the save keeps at most N (`pickFamilies`, `pickVocabularyTags`, `capPresentation`). Max is `ENRICH_FIELD_LIMITS`, which the editor and the database enforce. Google Update writes none of the three, so it has no limit.
- **Mesita Families** — the twenty-five the Description step picks from, with their emoji and meanings ([Families](../families/mesita-families.md)).
- **Google categories** — Allowed on Mesita beside Not allowed, under one search ([Google categories](../families/google-categories.md)). There is no category ↔ family matrix and no editor. Category rows carry no emoji.
- **Mesita Tags** — the full catalog, read-only.

Places are not listed there, and the counts are the real row counts.
