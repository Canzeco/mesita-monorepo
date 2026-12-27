# Safety checks

Every photo a person uploads by hand, and the text they type into a profile, is sent to OpenAI's moderation endpoint (`omni-moderation-latest`, free of charge) before it is stored or shown. The edit is refused when OpenAI flags a kind the Edition page has switched on. The check lives in `supabase/supabase/functions/_shared/edition/check.ts`; the call is `_shared/integrations/openai/moderation.ts`, which sends a photo as a base64 data URL and reads `results[0].categories`.

## The doors

These are every hand edit that writes a photo or free text today. `edition-callers.test.ts` pins that only these import the check.

| Door | Who | What is checked | How it is covered |
|---|---|---|---|
| `business-place-photo-upload` | a place's team, Business web and phone (the gallery's Add) | the photo | the function reads the file, checks it, and only then writes it to `place-images` (`_shared/places/business-photo-store.ts`) |
| `business-place-update` | a place's team, Business web and phone (the profile's Save) | the Presentation (`description`), the menu PDF's name and each menu row's name | checked in `applyPlaceUpdate` after the body is validated and before anything is written |
| Profile picture | a place's team | — | it is picked from the gallery or from this place's own uploads (`photo_not_ours` otherwise), so it was checked at upload |
| Menu | a place's team | the names only | a menu is a link (`https://`), not an upload; there is no menu image door |
| `consumer-profile-update` (avatar) | a guest, the phone app | the new profile photo | the app uploads straight to `consumer-avatars`, where nothing shows it until this save points `avatar_url` at it. The save downloads the object, checks it, stores the checked bytes under a name only the server can write and points `avatar_url` there (MESITA-8024). On a refusal it deletes the upload and writes nothing |
| `consumer-profile-update` (name) | a guest | first and last name | checked before the row is written |
| `business-notices-send` | a place's owner or editor | the notification's words | checked in `sendPlaceNotice` before the limit is taken and before anything is written ([A place's notification](../notifications/place-notices.md)); behind the flag `place_notices`, off |
| `business-me-update` (photo, name) | a person in Mesita Business | their Business photo and first and last name | the console uploads straight to `business-avatars`; the save checks the object, deletes a refused one and writes nothing, as the guest save does (MESITA-7576) |
| "Use my Instagram photo" | a guest's own tap | the copied picture | checked before it is stored (`instagram-photo-store.ts`, `edition` deps) |

Guests have no bio. Tags and families are picked from Mesita's lists and links are not text, so neither is checked.

**Never checked:** Create, Enrich, Fast Update, Deep Update and the image mirror (`store-place-images.ts`) never import the check, and the Instagram picture copied when a guest proves their account by message (`instagram-dm-proof.ts`) passes no Edition deps. A test pins both.

## Refusals

- **Flagged:** a photo answers 422 `photo_refused`, "This photo can't be used. Try another one."; a text answers 422 `text_refused`, "This text can't be used. Change it and try again." Nothing is stored or written.
- **Could not check** (no `OPENAI_KEY`, a timeout of 12 seconds, a non-200, an answer of another shape, an avatar that cannot be read back): 503 `photo_check_unavailable` or `text_check_unavailable`, "… Try again." The edit is never let through unchecked. A guest's avatar that could not be checked stays in the bucket for the retry; nothing points at it.
- **Switched off**, or no kind on: no call is made and the edit passes.
- **Settings unreadable:** the defaults are used, so the checks stay on.

The apps say the line in the person's language by its code: the phone in `apps/mobile/shared/src/lib/edge.ts` (`app.error.photoRefused` and its three siblings), Business web in `lib/attempt.ts` (`errors.photoRefused` …), in English and Spanish.

## What OpenAI judges

On a photo OpenAI judges sexual content, violence, graphic violence and the three self-harm kinds. Sexual content involving minors, harassment, hate and illicit acts it judges on text only; a sexual photo of anyone is caught by Sexual content. The page marks each kind Photos and text or Text only.

## The trail

Each refused or unchecked edit leaves one row in `edition_refusals` (EF-only): when, the account, the place (none for a guest), the door, the check (photo or text), the outcome (`refused` or `unavailable`) and the kinds. Never the photo or the text. No page shows it: a Settings page never holds a log. The `edition` section's read still returns the counts of the last 30 days and the newest 20 rows; the page ignores them.

## Testing

Never with real explicit material. The tests answer the moderation call with a stand-in (`moderateImpl`); a live check is a normal photo, which must pass, and a call with the key unset or the check forced to fail, which must refuse with "Try again".
