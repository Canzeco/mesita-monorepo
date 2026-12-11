# Where the words live

Every translated sentence lives in a catalog: one file (or one map) per language, keyed by the same keys as English. A screen never writes a translated sentence in place; it asks the catalog by key. Each app keeps its own catalogs and its own i18next instance, so nothing about language crosses the network between apps. A sentence in none of the catalogs below is English in every language.

## The system

The apps use i18next with react-i18next. Each app starts its instance in English, with English as `fallbackLng`, so a key a translation lacks reads English, never the key itself. Plurals use i18next's suffixes (`_one`, `_other`, and `_many` in Spanish and Portuguese). `packages/place-profile` has no i18n library: it is a plain React package, so the Next hosts that import it gain no dependency. It is a flat map per language with its own hook.

## The catalogs, app by app

**Phone app** (`apps/mobile/src/lib/i18n/`). One file per language in `locales/` (`en.json`, `es-MX.json`, `pt-BR.json`), nested by namespace: `app`, `bids`, `bookings`, `guest`, `home`, `me`, `mePartners`, `notifications`, `partners`, `pay`, `place`, `search`, `settings`, `signIn`, `social`, `tickets`, `upgrade`. The instance is `config.ts`; screens call `useT()` (`useT.ts`), and `useLocale()` gives the active code.

- Code outside a component reads `i18n.t` when it runs. A code-to-sentence map, such as the refusal maps in `features/pay/api.ts` and `features/wallet/api.ts`, is built with `catalogMap` (`catalog-map.ts`): each read returns the sentence in the language on screen at that moment.
- `components/` sits below the features and takes its few sentences from the root layout's `WordsProvider`.
- The place screen reads place-profile's catalog through its synced copy (`src/generated/shared/i18n/catalog.ts`) with `usePlaceT` (`place-catalog.ts`), so the phone and the web say one sentence in each language.
- The Business side reads the web console's catalogs, synced to `src/generated/business/i18n` (see below).
- Dates and numbers use `dateTag` / `guestTag` (`date-tag.ts`): the active language when the runtime accepts it, else `en-US`, so a bad tag never throws.

**Business Console** (`apps/web-business/src/i18n/`). One folder per namespace in `locales/`, each holding `en.json`, `es-MX.json`, `pt-BR.json` and an `index.ts` that pairs them: `account`, `add`, `all`, `appbar`, `bids`, `claim`, `credit`, `customers`, `errors`, `general`, `language`, `ledger`, `monitor`, `offers`, `onboard`, `onboarding`, `payouts`, `places`, `premier`, `profile`, `search`, `signin`, `tabs`, `views`. `catalogs.ts` lists the folders and merges them, so a key is still `<namespace>.<key>`. Folders exist so two PRs adding sentences to two pages never edit the same file; a new namespace adds its folder and one line to each list in `catalogs.ts`.

- Components call `useT()` (`useT.ts`); server components call `getServerT()` (`server.ts`). Both read the same catalogs, so a server page and its client children say the same sentence.
- A `lib/` function that builds a sentence takes the caller's `t` and defaults to `EN_T` (`english.ts`), so a test and an English reader read the same words from the catalog, never from a second literal.
- `attempt()` (`src/lib/attempt.ts`) has no `t`. Its no-answer sentence (`errors.noAnswer`) follows the `lang` attribute `I18nProvider` writes on `<html>`.
- The phone app's Business side reads these same files. `deno task sync-shared` copies them to `apps/mobile/src/generated/business/i18n`; never edit the copy.

**Guest web** (`apps/web-landing/src/i18n/`). One file per language in `locales/`, with the namespaces `guest`, `home`, `place` and `social`. Components call `useT()`. Code outside a component calls `say(key, vars, lng)` (`say.ts`), which reads the catalog files directly before i18next starts (on the server, in a test). A line said during render names its language, so the server HTML and the first frame never mix English with the visitor's language.

**Waiter page** (`apps/web-service/src/i18n/`). One flat file per language in `locales/`, by screen part: `common`, `scan`, `guest`, `ended`, `reason`, `cancel`, `clock`, `live`, `entry`, `ticket`, `done`, `gone`, `refusal`, `home`, `proof`, `error`. Components call `useT()`. Sentences built from a server answer come from `words.ts`: `reasonLabel` reads a stored cancel reason's label (`reason.*`, the same keys as `VISIT_CANCEL_REASONS`), and `refusalText` reads a refusal by its code (`refusal.<code>`). These keys are the one source of a cancel reason's words; `packages/place-profile` carries only the codes.

**Place screen** (`packages/place-profile/src/i18n/catalog.ts`). One flat map per language, `PLACE_PROFILE_CATALOGS`, read through `usePlaceProfileT` (`src/i18n/index.tsx`). It holds the screen's explanations, hints, empty states and errors: the Overview, Reviews, Social and Menu empty states, Buy Credits' How it works, its notices, confirmation and receipt labels, the Pay button's states, the daily-limit lines, and Prepay's wait scene. Shared `lib/` files that other screens also read (`credits-help.ts`, `offers.ts`) take the language as an argument and read the same map through `placeProfileWord(locale, key)`. With no language they read English; the constants `IN_PERSON`, `CREDITS_FOOTER`, `CREDIT_RULES` and `CREDITS_FAQS` are the English. `deno task sync-shared` copies the map to the phone app.

**The server.** Push sentences live in `supabase/supabase/functions/_shared/notifications/push-text.ts`. See [The server's language](server-language.md).

**Admin** has no catalog. It is English only. Its Brand page reads the glossary's `productNouns` and `actionNames` to name things ([The glossary](glossary.md)).

## Money and placeholders in a sentence

An amount is never written into a translation. A sentence names a slot (`{{amount}}` in i18next catalogs, `{amount}` in place-profile and the push catalog) and the caller fills it with `moneyLabel`'s one format: MX$1,150 or US$29, with the currency in front in every language. Dropping or renaming a slot in a translation would show a guest a price without its currency, or no price at all.

## The checks

- **`deno task check-glossary`**, in CI: every translation has exactly English's keys, and keeps the glossary's words in English. See [The glossary](glossary.md).
- **Phone app**: `src/lib/i18n/catalogs.test.ts` (jest) holds every es-MX and pt-BR value to English's `{{holes}}` and its written MX$ and US$.
- **Business Console**: `src/i18n/catalog-money.test.ts` (vitest) holds every translation to the placeholders English passes, and checks that money rows keep MX$ and US$ in all three languages.
- **Waiter page**: `src/i18n/catalogs.test.ts` (vitest) checks the browser pick, the English fallback, every cancel reason and refusal in all three, and the one money format.
- **Place screen**: the catalog's TypeScript type lists every key in every language, so a key missing in one language fails the package's typecheck.
- **Phone versus web place screen**: `deno task token-parity --strict`, in the same CI job, compares the phone's place-screen words against the place catalog.

## Adding a sentence

1. Add the key to English and to every other language of the same catalog (for the console, inside that namespace's folder).
2. Read it with the app's `useT()` (or `say`, `getServerT`, `placeProfileWord`), never as a literal.
3. If the sentence holds a glossary word, keep it in English in every translation.
4. Run `deno task check-glossary` and the app's tests; run `deno task sync-shared` when the catalog is place-profile's or the console's.
