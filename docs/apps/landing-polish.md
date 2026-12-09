# C1.6 The guest web after the switch-on

MESITA-6456 fixed what the J10 walk (MESITA-6442) found on the live site, in `apps/web-landing` unless it says otherwise ([C. The landing](landing.md) has the frame).

## Switching `GUEST_WEB`

Vercel binds env vars to a deployment, so a changed `GUEST_WEB` needs a new deployment, and `vercel redeploy` alone does not make one: the build runs `vercel.json`'s `ignoreCommand`, which compares the commit with the last deployed one, finds `apps/web-landing` and `packages/place-profile` unchanged, and cancels the build. Two ways that work: deploy the same commit with `vercel deploy --prod` from a tarball of that commit (`git archive`), so the build sees no previous commit and runs with the new env; or `vercel rollback` to the deployment built before the change, the fastest way to switch back.

## The fixes

- **Language.** `<html lang>`, the default title and description, and every guest page's `<title>` follow the request's `Accept-Language` (`lib/request-language.ts`, the `guest.title.*` keys); the root layout reads the request only with `GUEST_WEB` on, so the landing at `/` stays static and English with it off. The share card (`openGraph`) stays English, for crawlers; `/terms` and `/privacy` say `lang="en"` on their own wrapper, as they have no translation. **`/about`** reads the visitor's language: Spanish for `es-*` (`components/landing/words.ts`, `about-body.tsx`), English otherwise, Portuguese included until it has its own text; product and plan names stay English. The words the phone keeps English stay English here too: the tabs Home and Search (glossary terms), the family chips, the place tabs Overview · Reviews · Social · Menu, "per person", the Call and Website rows, and the home card's "Open · until". The place screen's open state ("Abierto hasta las 3 AM") and its "Loading place" line come from `@mesita/place-profile`'s catalog (`stateOpen*`, `stateClosed*`, `loadingPlace`), in the phone's words.
- **Where Home looks from.** A "Current location" ask that ends with nothing (blocked, or no answer by the 5 s stall) falls back to Distrito Tec at the stall, and the tab remembers it (`sessionStorage` `mesita:no-fix`), so the next page load, a place opened from `/` among them, starts on Distrito Tec at once while it asks again; a fix clears it.
- **The menu's lit tab** (`components/guest/use-lit-tab.ts`): a place opened over Search keeps Search lit; any other place lights Home.
- **The place's map.** The CSP's `frame-src` names `https://maps.google.com https://www.google.com`, so the Overview's map embed draws ([C1](landing-place.md)).
- **Contact and a menu** name the place in the tab.
- **Search on a phone**: the no-map line sits in the middle of the wash, clear of the card rail ([C1.2](landing-search.md)).
