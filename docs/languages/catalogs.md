# Where the words live

Every translated sentence lives in a catalog: one file (or one map) per language, keyed by the same keys as English. A screen never writes a translated sentence in place; it asks the catalog by key. Each app keeps its own catalogs and its own i18next instance, so nothing about language crosses the network between apps. A sentence in none of the catalogs below is English in every language. The catalogs are the first version of each text: the backend serves them, and staff can change any of them in Admin ([Texts from the backend](backend-texts.md)).

## The system

The apps use i18next with react-i18next. Each app starts its instance in English, with English as `fallbackLng`, so a key a translation lacks reads English, never the key itself. Plurals use i18next's suffixes (`_one`, `_other`, and `_many` in Spanish). `packages/place-profile` has no i18n library: it is a plain React package, so the Next hosts that import it gain no dependency. It is a flat map per language with its own hook.

## The catalogs, app by app

**Phone app** (`apps/mobile/shared/src/lib/i18n/`). One file per language in `locales/` (`en.json`, `es-MX.json`), nested by namespace: `app`, `bankAccount`, `bids`, `bookings`, `create`, `guest`, `home`, `me`, `notifications`, `pay`, `place`, `search`, `settings`, `signIn`, `social`, `tickets`, `upgrade`. The instance is `config.ts`; screens call `useT()` (`useT.ts`), and `useLocale()` gives the active code.

- Code outside a component reads `i18n.t` when it runs. A code-to-sentence map, such as the refusal maps in `features/pay/voucher-api.ts` and `features/wallet/gifts.ts`, is built with `catalogMap` (`catalog-map.ts`): each read returns the sentence in the language on screen at that moment.
- Every word is in the catalog, buttons and titles included (MESITA-7425): the short ones sit in each namespace's `label` group (`pay.label.howItWorks`), and the ones three or more screens share in `app.label`. They read the same English word in both files ([The glossary](glossary.md)). Only names stay in code: cities, countries, card brands and social networks. Ticket statuses come from `ticket-catalog.ts`. A module-level list reads its word through a getter (`get label() { return i18n.t(…); }`), so it follows the language and the served texts.
- `components/` sits below the features and reads the catalog through `useT()`, its only door to `lib/`.
- The place screen reads place-profile's catalog through its synced copy (`src/generated/shared/i18n/catalog.ts`) with `usePlaceT`, or `placeWord` outside a component (`place-catalog.ts`), so the phone and the web say one sentence in each language.
- The Business side reads the web console's catalogs, synced to `src/generated/business/i18n` (see below).
- Dates and numbers use `dateTag` / `guestTag` (`date-tag.ts`): the active language when the runtime accepts it, else `en-US`, so a bad tag never throws.

**Business Console** (`apps/web-business/src/i18n/`). One folder per namespace in `locales/`, each holding `en.json`, `es-MX.json` and an `index.ts` that pairs them: `account`, `add`, `appbar`, `bids`, `claim`, `commerce`, `common`, `credit`, `customers`, `errors`, `general`, `language`, `ledger`, `monitor`, `offers`, `onboard`, `onboarding`, `owner`, `payouts`, `places`, `premier`, `profile`, `search`, `signin`, `tabs`, `views`. `catalogs.ts` lists the folders and merges them, so a key is still `<namespace>.<key>`. Folders exist so two PRs adding sentences to two pages never edit the same file; a new namespace adds its folder and one line to each list in `catalogs.ts`.

- Every word is in the catalogs, buttons, menus, table heads and browser titles included (MESITA-7426): the short ones sit in each namespace's `label` group (`commerce.label.sign`), and the ones three or more pages share in `common.label`, the same English word in both files. The code keeps only names, the ticket statuses and the staff-only Admin tab. A table column is known to the code by its `id`, never by its label.
- Components call `useT()` (`useT.ts`); server components call `getServerT()` (`server.ts`). Both read the same catalogs, so a server page and its client children say the same sentence.
- A short label read outside a component (a column list, a browser title, a loading screen) calls `word(key)` (`word.ts`), which follows the language last drawn.
- A `lib/` function that builds a sentence takes the caller's `t` and defaults to `EN_T` (`english.ts`), so a test and an English reader read the same words from the catalog, never from a second literal.
- `attempt()` (`src/lib/attempt.ts`) has no `t`. Its no-answer sentence (`errors.noAnswer`) follows the `lang` attribute `I18nProvider` writes on `<html>`.
- The phone app's Business side reads these same files. `deno task sync-shared` copies them to `apps/mobile/business/src/generated/business/i18n`; never edit the copy.

**Guest web** (`apps/web-landing/src/i18n/`). One file per language in `locales/`, with the namespaces `common`, `guest`, `home`, `place` and `social`. Short words sit in `common.label`, and the place screens' own words (Upgrade, Contact, the menu viewer) in `place.page`, read through `usePlaceCopy()` (MESITA-7427). Only names, gift statuses, link previews, the legal pages and the landing's own marketing pages stay in code. Components call `useT()`. Code outside a component calls `say(key, vars, lng)` (`say.ts`), which reads the catalog files directly before i18next starts (on the server, in a test). A line said during render names its language, so the server HTML and the first frame never mix English with the visitor's language.

**Waiter page** (`apps/web-service/src/i18n/`). One flat file per language in `locales/`, by screen part: `common`, `scan`, `guest`, `ended`, `reason`, `cancel`, `clock`, `live`, `entry`, `ticket`, `done`, `gone`, `refusal`, `home`, `proof`, `error`, `pair`. Components call `useT()`. Sentences built from a server answer come from `words.ts`: `reasonLabel` reads a stored cancel reason's label (`reason.*`, the same keys as `VISIT_CANCEL_REASONS`), and `refusalText` reads a refusal by its code (`refusal.<code>`). These keys are the one source of a cancel reason's words; `packages/place-profile` carries only the codes.

**Visits card** (`apps/web-rewards/src/i18n/`). One flat file per language in `locales/`. Its phone sign-in lines carry the phone app's keys, which `packages/place-profile/src/lib/phone-sign-in.ts` picks. Admin › Translation does not edit it.

**Mesita Go** (`apps/web-go/src/i18n/`). One file per language in `locales/`, by screen part.

**Place screen** (`packages/place-profile/src/i18n/catalog.ts`). One flat map per language, `PLACE_PROFILE_CATALOGS`, read through `usePlaceProfileT` (`src/i18n/index.tsx`). It holds the screen's explanations, hints, empty states and errors: the Overview, Reviews, Social and Menu empty states, Buy Credits' How it works, its notices, confirmation and receipt labels, the Pay button's states, the daily-limit lines, and Prepay's wait scene. Its buttons, titles, tabs and spoken labels are there too, as `word…` keys (`wordReserve`, MESITA-7427), the same English word in both languages. Staff-only place states, ticket statuses and network names stay in code. Shared `lib/` files that other screens also read (`credits-help.ts`, `offers.ts`) take the language as an argument and read the same map through `placeProfileWord(locale, key)`. With no language they read English; the constants `IN_PERSON` and `CREDITS_FAQS` are the English. `deno task sync-shared` copies the map to the phone app.

**The server.** Push sentences live in `supabase/supabase/functions/_shared/notifications/push-text.ts`. See [The server's language](server-language.md).

**Admin** has no catalog. It is English only. Its Brand page reads the glossary's `productNouns` and `actionNames` to name things ([The glossary](glossary.md)).

## Money and placeholders in a sentence

An amount is never written into a translation. A sentence names a slot (`{{amount}}` in i18next catalogs, `{amount}` in place-profile and the push catalog) and the caller fills it with `moneyLabel`'s one format: MX$1,150 or US$29, with the currency in front in every language. Dropping or renaming a slot in a translation would show a guest a price without its currency, or no price at all.

## Checks and changes

The checks that hold these catalogs, how to add a sentence or a namespace, and how the copies reach the phone are [Managing translations](managing-translations.md).
