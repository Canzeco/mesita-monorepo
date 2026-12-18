# The gallery and the profile picture

A place has one gallery and one profile picture. The gallery is `places.photos`, a list of image URLs whose first photo is the cover (the hero). The profile picture is the round image beside the name. Enrich fills the gallery; the place can replace it, and once it does, its photos stick.

## Who fills the gallery

- **Create** writes Google's hero, one photo.
- **Enrich** overwrites the gallery with the Mesita ranking from the Images step ([Enrichment](../enrichment/README.md)). An empty ranking keeps the saved gallery.
- **Fast Update** never touches the gallery: it asks Google for no photo. A place that was never enriched keeps the one photo Create stored.
- **The place** edits it on Business › Profile › Photos.

Every reader shows the same list, so the guest app, Business and Admin always agree on the cover.

## How the place edits it

On Profile › Photos the place's team can add, reorder, make a photo the cover, and remove, up to the gallery number set on Admin › Settings › Places › Edition (10 at most, `ENRICH_FIELD_LIMITS.photos`). Admin has no gallery editor of its own; staff use the same card.

- **Upload.** `business-place-photo-upload` checks the photo against [Edition](../edition/safety-checks.md) (its size, then OpenAI's moderation) and only then stores it in the `place-images` bucket under the place's own folder. It reaches the gallery only when the page is saved.
- **Save.** `business-place-update` accepts `photos` only if every URL is one the gallery already holds or one this place uploaded. Anything else answers 400 `photo_not_ours`.
- **Sweep.** Because an upload is stored before Save, each upload also sweeps its place's folder (`_shared/places/business-photo-sweep.ts`): an original that neither `photos` nor the profile picture names, and that is more than a day old, is deleted with its sized copies. A file not named like an upload is never touched. The day protects a photo just uploaded in another tab.

## A saved gallery sticks

Saving the gallery makes it operator-owned: `enrichment_sources.operator_fields` lists `photos`, and every Enrich commit drops all its gallery keys (the photo analyses too) and keeps the saved list. Saving an empty gallery counts: the place emptied it on purpose, and Enrich will not refill it. The Photos card then reads "Enrich keeps it" beside **Reset** (`reset_fields: ["photos"]`), which hands the gallery back to the next Enrich.

## Sizes

Every stored original gets three WebP copies beside it: `@160.webp`, `@640.webp` and `@1280.webp` (`_shared/places/photo-sizes.ts`). `photos` keeps the original URL. Screens ask `photoUrl`, `SizedImage` or `SizedImg` from `@mesita/place-profile` for a size and fall back to the original if the copy is missing.

## The profile picture

`places.profile_photo` is the place's own pick, null until it chooses. The place reader answers `profile_photo` as the pick, else the first photo (`_shared/places/place-read.ts`), so a new place's picture is its cover and follows the cover until someone picks. The read also returns `profile_photo_pick`, the raw pick, for the Profile picture card.

Create, Enrich and Fast Update never write it, so a pick survives all of them and any reordering. "Use the cover" saves null. The place's team saves it through `business-place-update` with the same guard as the gallery: a photo the gallery shows (before or after this save) or one the place uploaded, else `photo_not_ours`.
