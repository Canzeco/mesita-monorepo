# Where a profile is managed

A place profile has one editor: the place's page in Mesita Business (`business.mesita.ai/places/[id]/…`). The place's owner and editors use it (a viewer sees it and changes nothing), and Mesita staff use the same screens, with staff-only cards added. The admin console finds places and works on many at once, and shows the vocabularies on Settings › Places › Categories, but it has no profile editor of its own.

## The place's page in Business

Staff reach it from Admin › **Single Place** (`/manage-single`): one box finds a place by name or by Google Place ID, and a hit opens the place in Business. A Google Place ID that Mesita does not hold yet offers Create first, then opens the same way.

**Reading.** The page reads the profile only through `business-place-get`, whose shared reader is `_shared/places/place-overview.ts`. It answers the place, the stored families (`familyStored`), the family options, the tag catalog, the field limits, the view threshold for auto-enrich and `profile_stats` (how many members viewed and saved the place). It does not read `place_categories`: the Google category line shows the slug in words, so the read never fails on that table.

**Saving.** Every save goes through `business-place-update` and the shared save `_shared/places/place-update-apply.ts`. The owner and editors write only the fields a guest reads, a viewer is refused (403 `viewer_only`); a super-admin writes every editable field ([who writes each field](profile-spec.md)). A save that changes the Instagram or Facebook link then runs Update Reviews in the background.

**The Profile tab** holds:

- **Basics**: Google name, Google price, Google category, Mesita families, Mesita presentation, Mesita tags.
- **Location**: Google Place ID, Google address, Mesita Zone and a map, all read-only.
- **Hours** and **Links**: editable; a save pins them.
- **Photos** and **Profile picture** ([the gallery](gallery-and-photos.md)).
- **Google Reviews**: stars, counts and the stored reviews. The old `/reviews` address redirects here.

**The Admin tab** is staff only; an owner who opens it lands on Profile. It holds, in one column, Scores, **Profile States**, **Place States**, **Special actions**, **Links Found**, **Google ID**, Foursquare, the Rush table, then Verification and Team ([Managers](../managers/README.md), [Verifications](../verifications/README.md)), then Embedding and Metadata (`sections/AdminSection.tsx`). Special actions are the five writes Mesita runs on one place: Rebuild (`business-place-enrich`; on a place already built it asks to confirm), Fast Update (`business-place-google-update`), Deep Update (the Reviews Sync), Enable and Disable (`business-place-listed-set`; Disable asks to confirm). There is no step-by-step enrichment card; each run's stamps stay in `place_enrichment_events`. The states are explained in [the state of a place](place-states.md).

## Admin › Multiple Places

`/manage-multiple` works on many places at once: one list, from Mesita, a Google search or pasted IDs, and one bar that runs Create, Fast Update, Deep Update, Rebuild, Enable, Disable or Delete on the places in the box; a place that cannot take the action says why. Its header holds **Re-pick families** ([re-pick and the eval](../families/repick-and-eval.md)). The verbs themselves are explained in [Creation](../creation/README.md) and [Updation](../updation/README.md).

## Settings › Places › Categories

`/families` is a read-mostly page that shows how places are described. It reads `admin-families-get` and has four sections:

- **Limits.** A table of three fields (families per place, Presentation length in characters, tags per place) with a Create limit, an Enrich limit and the hard Max. The two stage limits are live settings on `app_config.enrichment_config`, saved through the `enricher` config section; a save sends back the stamp it read, so a page someone else saved under is refused rather than written over. Each limit binds twice: the Description prompt asks for no more than it (Create's door in `_shared/places/create-door-profile.ts`, Enrich in `_shared/enrich/enrich-synthesis.ts`, the families re-pick as Enrich), and the save keeps no more than it (`pickFamilies`, `pickVocabularyTags`, `capPresentation`). Max is `ENRICH_FIELD_LIMITS`, which the editor and the database enforce: 7 families, 2,000 characters, 20 tags. Fast Update writes none of the three.
- **Google categories.** Allowed on Mesita beside Not allowed, under one search ([Google categories](../families/google-categories.md)).
- **Mesita Families.** The twenty-five, each with its emoji and the meaning the model reads ([Mesita Families](../families/mesita-families.md)).
- **Mesita Tags.** The full catalog grouped by facet, read-only.

No places are listed there. The page never edits a vocabulary; vocabularies change by migration ([vocabularies](../families/taxonomy.md)).
