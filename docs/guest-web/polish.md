# C1.6 The guest web after the switch-on

How to switch `GUEST_WEB`, and the rules every guest page of `apps/web-landing` follows for language ([C. The landing](overview.md) has the frame).

## Switching `GUEST_WEB`

Vercel binds env vars to a deployment, so a changed `GUEST_WEB` needs a new deployment. `vercel redeploy` alone does not make one: the build runs `vercel.json`'s `ignoreCommand`, which compares the commit with the last deployed one, finds `apps/web-landing` and `packages/place-profile` unchanged, and cancels the build. Two ways work:

- Deploy the same commit with `vercel deploy --prod` from a tarball of that commit (`git archive`), so the build sees no previous commit and runs with the new env.
- `vercel rollback` to the deployment built before the change. This is the fastest way to switch back.

## Language

- `<html lang>`, the default title and description, and every guest page's `<title>` follow the request's `Accept-Language` (`lib/request-language.ts`, the `guest.title.*` keys). The root layout reads the request only with `GUEST_WEB` on, so the landing at `/` stays static and English with it off.
- The share card (`openGraph`) stays English, for crawlers.
- `/terms` and `/privacy` say `lang="en"` on their own wrapper, as they have no translation.
- **`/business`** reads en, es-MX and pt-BR from the `guest.business.*` keys. These stay English: product and plan names (Mesita Business, Place Discovery, Credit Vouchers, Credit Bids, Credit Gifts, Business Free, Business Premier), the glossary words (Home, Search, Claim, Small, Medium, Big) and the console's tab names. Section names translate. Claim follows the phone ("Haz Claim de tu lugar", "Faça o Claim do seu lugar"). No language says instant about the money. The menu's link reads For business, Para negocios, Para negócios.
- The words the phone keeps English stay English here too: the tabs Home and Search, the family chips, the place tabs Overview · Reviews · Social · Menu, "per person", the Call and Website rows, and the card's Open and Closed.
- The place screen's open state ("Abierto hasta las 3 AM") and its "Loading place" line come from `@mesita/place-profile`'s catalog (`stateOpen*`, `stateClosed*`, `loadingPlace`), in the phone's words.

## A stored "here"

The web no longer offers Current location, but a visitor whose device still holds "here" from an older visit is asked for a fix. An ask that ends with nothing (blocked, or no answer by the stall) falls back to Distrito Tec, and the tab remembers it (`sessionStorage` `mesita:no-fix`, `lib/use-user-location.ts`), so the next page load starts on Distrito Tec at once while it asks again. A fix clears it.
