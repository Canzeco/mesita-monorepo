# Managing translations: adding, syncing, checking

This page is the working half of the translation system: how a sentence, a namespace or a whole language is added, how the phone and the web stay on the same words, and which tools and checks hold it all together. Where the words live is [Where the words live](catalogs.md); who reads which language is [How each app picks its language](choosing-the-language.md).

## The rules

- **English first.** Every sentence is written in English, then in `es-MX`. A translation has exactly English's keys, no more and no fewer.
- **No literal on a screen.** A screen reads a sentence by key from its app's catalog. A sentence written in place is English in every language, and a reviewer treats it as a bug.
- **The glossary words stay English.** Navigation, buttons, tabs, product names and ticket statuses read the same English word in every language ([The glossary](glossary.md)).
- **Slots, never amounts.** A sentence names a slot (`{{amount}}`, or `{amount}` in place-profile and the push catalog) and the code fills it with `moneyLabel`'s text. A translation keeps every slot English has, and its written MX$ and US$.
- **One source per sentence.** Words two apps share are written once and copied by a script, never retyped (below).
- **Generated copies are never hand-edited.** Anything under `apps/mobile/shared/src/generated/` is rewritten by `deno task sync-shared`.
- **The server answers with codes.** An Edge Function never translates a refusal; the client keys its catalog by the `code` ([The server's language](server-language.md)).
- **Spanish is Mexican, informal, Spanglish by design** ([The Spanish the product uses](spanish-words.md)).

## Adding a sentence

1. Pick the catalog of the app that shows it ([Where the words live](catalogs.md)). For the Business Console, the namespace folder of the page; for the phone, the namespace in each `locales/*.json`.
2. Add the key to English and to every other language of that catalog, in the same commit.
3. Read it with the app's reader: `useT()`, `getServerT()`, `say()`, `catalogMap()`, `usePlaceProfileT()` or `placeProfileWord()`. Never as a literal.
4. Keep any glossary word in English in every translation, and every slot English has.
5. Run `deno task sync-shared` and commit the copies: the backend's, and the phone's when the catalog is place-profile's or the console's.
6. Run `deno task check-glossary` and the app's tests.

**A refusal code** a client should translate: add `refusal.<code>` (waiter page) or a row in the code-to-key map (`catalogMap` in the phone's `features/*/api.ts`) beside the catalog key. Until then the client shows the server's English sentence.

**A push sentence**: a key in every language of `PUSH_TEXT` (`supabase/supabase/functions/_shared/notifications/push-text.ts`), read by `pushText`. It ships with the Edge Function deploy, not with an app build.

## Adding a console namespace

Create `apps/web-business/src/i18n/locales/<namespace>/` with `en.json`, `es-MX.json` and an `index.ts` that pairs them, then add one line to each list in `catalogs.ts`. Run `deno task sync-shared`: the phone's Business side reads the new folder from its copy.

## Words the phone and the web share

The repo has no shared JavaScript workspace: every app is its own install root. So shared words travel by copy, made by `scripts/sync-shared.ts` and gated by CI.

| Source (edit here) | Copy (never edit) | Who reads the copy |
|---|---|---|
| `apps/web-business/src/i18n/locales/**` | `apps/mobile/business/src/generated/business/i18n/**` | the phone's Business side, through `useBusinessT` |
| `packages/place-profile/src/i18n/catalog.ts` | `apps/mobile/shared/src/generated/shared/i18n/catalog.ts` | the phone's place screen, through `usePlaceT` |
| `packages/place-profile/src/lib/ticket-catalog.ts` | `_shared/tickets/catalog.ts` and the phone's copy | every ticket status label |
| the phone's, guest web's, console's and place screen's catalogs, and the glossary | `_shared/texts/catalogs.ts` | the backend ([Texts from the backend](backend-texts.md)) |
| `packages/place-profile/src/lib/money.ts` | `_shared/core/money-label.ts` and the phone's copy | the one money format, in every sentence |

The guest web and the Business Console import `@mesita/place-profile` directly, so they need no copy. The phone's own guest catalogs and the guest web's catalogs are separate files that cover the same screens; nothing copies between them, and where they overlap a reviewer keeps the two in step by eye. The one automatic comparison is the place screen: `deno task token-parity --strict` fails when a phone `place.*` sentence and the place catalog disagree.

## Adding a language

A third language touches every place that lists the two codes. None of it is automatic. Portuguese was one and can come back from git ([Future › Portuguese](../future/portuguese.md)).


- **Catalogs**: a new file beside each `en.json` in the phone, the guest web, the waiter page and each console namespace; a new map in `PLACE_PROFILE_CATALOGS` and its `PlaceProfileLocale` type; a new block in `PUSH_TEXT`.
- **The picks**: the language lists and base-language mapping in `apps/mobile/shared/src/lib/i18n/language.ts`, `apps/web-landing/src/i18n/language.ts`, `apps/web-business/src/i18n/languages.ts` and `apps/web-service/src/i18n/languages.ts`; each Language row's options.
- **The server**: `GUEST_LOCALES` and `guestLocaleOf` (`_shared/consumers/consumer-doc-patch.ts`), `pushLocaleOf` (`push-text.ts`), `QUESTIONNAIRE_LANGUAGES` (`_shared/business/credit-questionnaire.ts`), the debt Checkout's lines (`_shared/business/commerce-debt.ts`), and the credit-line and invite emails (`_shared/admin/credit-line-notify.ts`, `_shared/business/invite-email.ts`).
- **Sentences beside the code**: the place page's extra words (`apps/web-landing/src/components/guest/place/copy.ts`), the pricing page (`components/landing/pricing-page.tsx`), a visit's cancel sentences (`VISIT_CANCEL_GUEST` in place-profile's `ticket-catalog.ts`) and the two legal lines (`credits-help.ts`).
- **The database**: a migration widening the CHECK constraints `consumers_locale_known` and `consumer_push_tokens_locale_known`. Both already allow `pt-BR`.
- **iOS**: a file in `apps/mobile/consumer/locales/` and a line in `shared/app-config.js`'s `locales`, for the permission prompts.
- **Config-held legal lines**: `CHECKOUT_COPY_LANGS` holds only `en` and `es`; any other language falls back to the package's built-in defaults.

`check-glossary` finds a new catalog file on its own, so the new language is held to English's keys and the glossary the day it lands.

## The tools

| Tool | What it does | Where it runs |
|---|---|---|
| `deno task check-glossary` (`scripts/check-glossary.ts`) | Every translation has English's keys, and keeps the glossary's words | required job in `.github/workflows/rules.yml` |
| `deno task sync-shared` / `sync-shared:check` | Writes, or checks, the copies above | the check in `.github/workflows/shared.yml` |
| `deno task token-parity --strict` | The phone's place-screen words against the place catalog | `rules.yml` |
| `deno task test:rules` | The tests of `check-glossary`, `sync-shared` and the vocabulary ratchet | `rules.yml` |
| Phone `src/lib/i18n/catalogs.test.ts` (jest) | Every `es-MX` value keeps English's slots and written MX$ and US$ | `mobile.yml` |
| Console `src/i18n/catalog-money.test.ts` (vitest) | Every translation keeps the slots English passes; money rows keep MX$ and US$ | `web.yml` |
| Waiter page `src/i18n/catalogs.test.ts` (vitest) | The browser pick, the English fallback, every cancel reason and refusal in both languages | `web.yml` |
| Place-profile typecheck | `PlaceProfileCatalogKey` lists every key in every language | `web.yml` |
| `scripts/vocabulary-ratchet.ts` | Retired words in human-facing strings ([Vocabulary](../vocabulary/banned.md)) | `deno task test:rules` |

`deno task verify checks` names the checks a given change owes.

## What no tool catches

- A translation that is wrong, or that drops meaning. Review by a reader of the language is the only check.
- An English literal written on a screen instead of a key.
- A glossary exception whose key later turns back into the product term ([The glossary](glossary.md)).
- Drift between the phone's guest catalogs and the guest web's outside the place screen.
