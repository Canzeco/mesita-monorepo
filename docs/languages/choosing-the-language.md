# How each app picks its language

Every app maps a language tag to a catalog the same way, then decides whose tag to read. The mapping is by base language: `en-*` reads English, `es-*` reads `es-MX`, and any other language reads English. A list of tags (a phone's settings, a browser's Accept-Language) is read in order, highest q-value first, and the first tag with a catalog wins, so a French browser that also lists Spanish reads Spanish. Portuguese is the one exception: `pt-*` reads English on the spot, whatever follows it in the list, because Mesita once had it and took it out. What differs per app is where the choice comes from.

| App | Who decides | Where a choice is stored | Gate |
|---|---|---|---|
| Phone app, guest side (`apps/mobile`) | The guest's saved choice, else the phone's languages | `consumers.locale` | `guest_language` (on) |
| Phone app, Business side | The phone app's active language | (the guest's `consumers.locale`) | `business_language` (on) |
| Business Console (`apps/web-business`) | The owner's saved choice, else the browser's Accept-Language | Cookie `mesita_business_lang` | `business_language` (on) |
| Guest web (`apps/web-landing`) | The browser only | Nowhere | None |
| Waiter page (`apps/web-service`) | The browser only | Nowhere | None |
| Visits card (`apps/web-rewards`) | The browser only | Nowhere | None |
| Mesita Go (`apps/web-go`) | The link's `?lang=`, else the choice kept, else the browser | A cookie, for a year | The other language's name, at the foot of every page |
| Admin (`apps/web-admin`) | Nobody: English only | Nowhere | None |
| Place screen (`packages/place-profile`) | Its host app | Nowhere | The host's |

## The flags

Both flags live in `app_config.feature_flags`, are declared in `FLAGS` (`supabase/supabase/functions/_shared/core/flags.ts`) and are off unless the stored value is `true`. A migration switches one; the next request reads it.

- **`guest_language`** gates the guest app and every push. It is on (migration `20270130124700_guest_language_on.sql`). Off, every guest and every push reads English and Settings has no Language row. Clients learn it from `consumer-profile-get`, which answers `flags.guest_language` beside the profile.
- **`business_language`** gates the Business Console and the phone's Business side. It is on (migration `20270131230000_business_language_on.sql`). Off, both read English and Account shows no Language row. Clients learn it from `business-identity-get`'s `flags`.

## The phone app, guest side

The pick lives in `apps/mobile/shared/src/lib/i18n/language.ts` (`activeLanguage`, `deviceLanguage`):

1. Flag off: English.
2. Else the saved `consumers.locale`, if it is one of the two codes.
3. Else the phone's first language with a catalog, from expo-localization's `useLocales`, in the order the phone's settings list them.
4. Else English.

`useFollowLanguage` (`src/features/settings/language.ts`), mounted once by the root layout, switches i18next to that pick. It follows the flag for any session with a guest row, anonymous and onboarding included. Signed out, or before the profile is read, the app reads English. A change to the phone's languages is followed live.

**Settings › Language** sits under Phone (`src/features/settings/components/language-row.tsx`). It offers Device language, English and Español, each named in its own language so a guest who cannot read the current one still finds theirs. The phone's own picker opens over the row. A tap writes the cached profile first, so the app switches at once, then saves `locale` through `consumer-profile-update` (Device language saves `null`). Saves run one after the other, so the server ends on the last tap. If the last save is refused, the app goes back to the locale the server last kept and shows an alert. `consumer-profile-update` takes the two codes or `null`. It stores `pt-BR` as `en`, because phone builds from before 2026-12-17 still offer Portuguese; it refuses anything else with a 400 and writes nothing. Those older builds keep their own Portuguese sentences until the guest updates the app.

The cached profile is persisted, so after the flag is turned off a cold start reads the last language until the profile is read again.

**The iOS permission prompts** (camera, location, photo library) follow the phone's own language, not the app's setting. Their Spanish strings are Expo `locales` in `shared/app-config.js` (`consumer/locales/es.json`), with `CFBundleAllowMixedLocalizations` on. Android's own permission dialogs carry no app text.

## The phone app, Business side

The Business side (`src/features/business`) reads the web console's own catalogs, copied in by `deno task sync-shared` to `src/generated/business/i18n`. `useBusinessT(languageOn)` (`src/features/business/access/words.ts`) reads them in the app's active language while `business_language` is on, and in English while it is off. There is no separate Business choice: the Business Account screen shows the same Language row as guest Settings, which saves `consumers.locale`. See [Business side](../mobile-app/business-side.md).

## The Business Console

The server decides and the browser follows, so the first paint and later switches agree. `getConsoleLanguage` (`apps/web-business/src/i18n/server.ts`), cached once per request:

1. Flag off: English, and the cookie is never read.
2. Else the cookie `mesita_business_lang` (`en` or `es-MX`; a cookie that still holds `pt-BR` reads `en`).
3. Else the first Accept-Language tag with a catalog.
4. Else English.

Following the browser means the server's reading of Accept-Language, never `navigator.languages`.

**Why a cookie.** A console account is an auth user with `place_members` rows and no profile row to hold a setting. The cookie sits on the console's own domain for a year (`LANGUAGE_COOKIE_MAX_AGE`), survives sign-out, and is absent until the owner picks a language.

**Account › Settings › Language** (`src/components/shell/AccountSettings.tsx`, and nowhere else; MESITA-7535) is two buttons, English and Español, the active one dark (MESITA-7471; it was a select that also offered "Browser language"), hidden while the flag is off. A pick writes the cookie and switches the console at once, with no reload.

**Static routes.** Only the `(console)` layout and its pages call `getConsoleLanguage`; reading cookies elsewhere would force every route to render per request. The landing (`/`) and `/auth/*` build static in English with `html lang="en"`. `PublicI18n` (`src/i18n/I18nProvider.tsx`) then reads the saved cookie in the browser and switches to it; a browser with no saved choice stays English.

**Turning the flag off** takes effect on the next server render: `I18nProvider` adopts each new server answer (enabled, language, choice, browser) without remounting the shell.

The place screen preview inside the console gets the console's language through `PlaceProfileI18nProvider` (`placeProfileLocale` in `src/i18n/languages.ts`).

## The guest web

mesita.ai's guest pages (`apps/web-landing`) follow the device (`src/i18n/language.ts`) unless the visitor picks EN / ES in the wide top bar, a choice kept in the `mesita_lang` cookie (MESITA-7442). A Spanish address, `/es/discover/<city>`, comes before both (`readingLanguage`, MESITA-8167); titles, `<html lang>` and the pricing page follow the same rule on the server. The `(guest)` layout and the root page read the request's Accept-Language on the server and pass it to `GuestLanguageProvider` (`src/i18n/GuestLanguageProvider.tsx`), so the server render is already in the visitor's language. After hydration the provider reads `navigator.languages` and follows its `languagechange` events. It drives three things at once: i18next, the place screen's `PlaceProfileI18nProvider`, and `<html lang>`. Leaving the guest web (into the English pages such as pricing, privacy and terms) puts both back to English. See [Guest web](../guest-web/README.md).

## The waiter page

The waiter page (`apps/web-service`) has no account and no setting. The root layout reads Accept-Language once (`browserLanguage` in `src/i18n/languages.ts`), sets `<html lang>` and hands the language to `I18nProvider` (`src/i18n/I18nProvider.tsx`). Every route renders on demand, so the first paint is already in the waiter's language. See [Pay bill](../pay-bill/the-waiters-side.md).

## The place screen

`packages/place-profile` never picks a language. Its host passes one through `PlaceProfileI18nProvider` (`src/i18n/index.tsx`): the guest web passes the visitor's, the console passes the console's, and the phone reads the same catalog through `usePlaceT` in the app's active language. A shared `lib/` function that other screens also call takes the language as an argument and reads English without one.
