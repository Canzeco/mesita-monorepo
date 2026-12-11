# A3. Languages

Every app starts in English, the base and the fallback for any missing key. The three codes are `en`, `es-MX` and `pt-BR` everywhere: place-profile, mobile, web-business, web-service and web-landing each carry those three catalogs. Navigation, buttons, product names and ticket statuses are the same English word in every language.

## The switches

Two feature flags in `app_config.feature_flags` gate translation, each off unless its key holds `true`, and each turned on or off by a migration:

- `guest_language`: the phone app and every push. **On** since migration `20270130124700_guest_language_on.sql` (MESITA-5915): the app and every push read in the guest's language. Turning it off is one more migration; off, every guest and every push reads English.
- `business_language`: the Business Console. Off, the console is English for every owner.

The waiter page and the guest web have no flag: they follow the browser.

Where a choice is stored: a guest's on their profile, `consumers.locale`; an owner's in the cookie `mesita_business_lang`; a phone's own language, for its pushes, in `consumer_push_tokens.locale`.

## The namespaces

- **mobile**, one file per language in `src/lib/i18n/locales/`: `app`, `bids`, `bookings`, `guest`, `home`, `me`, `mePartners`, `notifications`, `partners`, `pay`, `place`, `search`, `settings`, `signIn`, `social`, `tickets`, `upgrade`. The phone's place screen also reads place-profile's catalog through its synced copy (`usePlaceT`). Models read the catalog when they run (`i18n.t`; code-to-sentence maps through `catalogMap`). `components/` takes its few sentences from the root layout's `WordsProvider`. The iOS permission prompts read Spanish and Portuguese from Expo `locales` (`es`, `pt-BR`). A jest test (`catalogs.test.ts`) holds every translation to English's `{{holes}}` and its written MX$/US$.
- **web-business**, one folder per namespace: `account`, `add`, `all`, `bids`, `claim`, `credit`, `customers`, `errors`, `general`, `language`, `monitor`, `offers`, `onboard`, `onboarding`, `payouts`, `places`, `premier`, `profile`, `search`, `signin`, `tabs`, `views`.
- **place-profile**: one flat map, `src/i18n/catalog.ts`.
- **The server**: the push sentences, `_shared/notifications/push-text.ts`.
- **web-service**, one flat file per language in `src/i18n/locales/`, by screen part: `common`, `scan`, `guest`, `ended`, `reason`, `cancel`, `clock`, `live`, `entry`, `ticket`, `done`, `gone`, `refusal`, `home`, `proof`, `error`.
- **web-landing**, one file per language in `src/i18n/locales/`: `guest`, `home`, `place`, `social` ([C1.6](landing-polish.md)).

A screen whose sentences are in none of these is still English.

## Never translated

The glossary's terms and every ticket status label ([A3.1](languages-glossary-and-guest.md)), the place's name (a push's title included), people's names, and the line the server writes for a like (`socialLine`).

## The waiter page

web-service ([service.mesita.ai](http://service.mesita.ai)) follows the browser and has no setting, because the page has no account and no flag.

- The root layout reads the request's Accept-Language once (`browserLanguage` in `src/i18n/languages.ts`: `es-*` es-MX, `pt-*` pt-BR, anything else English), sets `<html lang>` and hands the language to `I18nProvider` (`src/i18n/I18nProvider.tsx`, one i18next instance per render from `src/i18n/config.ts`). Every route renders on demand, so the first paint is already in the waiter's language.
- Components read `useT()`. Sentences built from a server answer come from `src/i18n/words.ts`: a stored cancel reason's label (`reason.*`, the same keys as `VISIT_CANCEL_REASONS`) and every refusal (`refusalText`, by its code: `refusal.<code>` for each code of the server's `REFUSALS` in `pay-bill.ts`). The server keeps its English sentence, and a code the catalogs lack reads as that sentence.
- **Translated:** the guest check question and its lines, the amount questions and lines, the cancel picker's question, the Reconnecting line, the timer, the handshake's sentences, both end screens, All done, the gone screen, and the explanations on the home page and the proof page (`/proof/<token>`).
- **English in every language:** every button, the step bar (Guest, Bill, Payment, Receipt), the statuses (Paid, Ready, Waiting, Confirming…) and the product names. Pay Bill stays Pay Bill inside a translated sentence.
- Amounts are `moneyLabel`'s one format passed in as `{{amount}}`: MX\$1,150 in every language.
- `reason.*` is the one source of a cancel reason's words: `packages/place-profile` carries only the reason codes. The cancel note is cut at `WAITER_CANCEL_NOTE_MAX` code points by `clipNote` (`src/lib/bill-api.ts`), the way the server counts it. Closing the picker with a typed note asks "Discard the note you typed?" first, and the picker sends one cancel per checkout.

## The Business Console

Behind `business_language`. Off, Account has no Language row.

- **The pick.** On, the console's language is the owner's saved choice, else the browser's first language that has a catalog (`es-*` reads es-MX, `pt-*` reads pt-BR, `en-*` reads English), else English. Account has a Language row under the account card: Browser language, English, Español, Português (Brasil). A pick switches the console at once, with no reload.
- **Turning the flag off** switches it too: `I18nProvider` takes the server's answer (enabled, language, choice, browser) and adopts each new one, so the next server render puts the console back in English without remounting the shell.
- **The system** is i18next + react-i18next, one instance per render (`apps/web-business/src/i18n/config.ts`). Catalogs are one folder per namespace, `src/i18n/locales/<namespace>/{en,es-MX,pt-BR}.json` with an `index.ts` each, merged by `src/i18n/catalogs.ts` so keys stay `<namespace>.<key>`. Two PRs adding strings for different pages touch different files; a new namespace adds one line to each list in `catalogs.ts`. `useT` (`src/i18n/useT.ts`) falls back to English for a missing key.
- **What is translated.** Every explanation in the console comes from the catalogs. Menus, buttons, product names and statuses stay English.
- **Sentences built in `lib/`.** A lib function that builds a sentence takes the caller's `t` (`useT()` in a component, `getServerT()` on the server) and defaults to `EN_T` (`src/i18n/english.ts`), so a test and an English reader read the same words. `attempt()` (`src/lib/attempt.ts`) has no `t`: its no-answer sentence (`errors.noAnswer`) follows the `lang` attribute `I18nProvider` writes on `<html>`.
- **The check.** `catalog-money.test.ts` holds every es-MX and pt-BR sentence to the placeholders English passes in, and checks that a Credit row and a voucher ticket keep MX$ and US$ in all three languages.
- **Where the choice is stored:** the cookie `mesita_business_lang` (en, es-MX or pt-BR; absent is Browser language) on the console's domain, a year long. A console account is an auth user with `place_members` rows and no profile row to hold a setting, so the cookie is the store. It survives sign-out. The server reads it with Accept-Language (`getConsoleLanguage` in `src/i18n/server.ts`, once per request). Only the (console) layout and its pages call it; the root layout reads no cookies, so `/` builds static with `html lang="en"`, which the provider corrects after hydration. "Browser language" is the server's Accept-Language reading alone.
- **The place screen preview** inside the console gets the console's language through `PlaceProfileI18nProvider` (`placeProfileLocale`).

The glossary, its check, the phone's language and the language of a push: [A3.1 Languages: the glossary and the guest app](languages-glossary-and-guest.md).
