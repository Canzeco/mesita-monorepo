# The Edition page

Admin › Configurations › **Edition** (`/edition-config`, `apps/web-admin/src/app/(app)/edition-config/`) sets the rules a hand edit must pass. It sits after Creation and Updation on the rail. It configures; it never edits a place.

## The cards

- **Safety checks:** **Check uploaded photos** and **Check edited text**, each on or off. Both start on. Off, that check makes no call and every edit of that kind passes.
- **Which kinds are refused:** one switch per moderation category, in plain words, each marked Photos and text or Text only. Sexual content, Sexual content involving minors, Graphic violence and Self-harm start on. With every kind off the checks refuse nothing and make no call; with both checks off the switches lock.
- **Photo limits:** **Largest photo · MB** (1–8; the `place-images` bucket takes 8 MB at most) and **Most photos in a gallery** (1 to Enrich's own cap of 10). These were code constants until MESITA-6908; the gallery number is also what the Business editor's Photos box reads (`business-place-get`'s `fieldLimits.photos`). A guest's photo is shrunk by the phone to 512 px and capped by its own bucket at 2 MB, so it has no setting here.
- **Save.**
- **Refusals:** how many edits the checks refused, and how many could not be checked, in the last 30 days, then the newest rows: when, the edit, the kinds, the place, the account.
- **FAQs** (`faqs.tsx`).

The ranges, the list of kinds and the trail come with the read; the page holds no copy of them.

## Saving

The settings are `app_config.edition_config`, read and written through the `edition` section of `admin-config-get` and `admin-config-update` (`_shared/admin/config-section-edition.ts`). A save sends only the keys that changed, with the stamp the page loaded; a stale or missing stamp answers 409 `config_conflict` and writes nothing. A value out of range answers 400 and is never clamped. A failed load shows the launch values, says so, and keeps Save off. The one reader the doors obey is `_shared/edition/edition-config.ts`. A change applies from the next upload or save; what is already on Mesita is not checked again.
