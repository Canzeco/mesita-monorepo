# Languages

**This folder is the translation management system**: where every translated sentence is stored, how each app picks a language, how words are added and shared between the phone and the web, and the tools and checks that hold it. Mesita reads in two languages: English (`en`) and Mexican Spanish (`es-MX`). English is the base. Every sentence is written in English first, and English is the fallback for any key a translation lacks. The two codes are the same everywhere: the phone app, the guest web, the Business Console, the waiter page, the place screen package, the push sentences on the server, and the database columns that store a choice (`consumers.locale`, `consumer_push_tokens.locale`).

**There is no Portuguese.** The product had Brazilian Portuguese (`pt-BR`) until 2026-12-17 and Pato took it out: English and Spanish only (MESITA-7237). A phone, browser, cookie, link or request that still says `pt` or `pt-BR` reads English and is never refused. What it was and how to bring it back is [Future › Portuguese](../future/portuguese.md).

The house style is deliberate Spanglish. Only explanations and longer text are translated. Navigation, buttons, product names and ticket statuses stay the same English word in every language: a Spanish guest taps **Pay Bill** and reads "Muéstrale esta pantalla a tu mesero". The list of words that stay English is the **glossary**, `assets/i18n/glossary.json`, and a required CI check (`deno task check-glossary`) fails any translation that changes one.

Each app picks its language its own way. Apps with an account remember a choice (the guest's `consumers.locale`, the owner's `mesita_business_lang` cookie); apps without one (the guest web, the waiter page) follow the browser. Two feature flags gate translation in the signed-in apps: `guest_language` (on) for the guest app and its pushes, `business_language` (on) for the Business Console and the phone's Business side. Admin is English only. Edge Functions never read a request's language: they answer in English with a stable `code`, and the client turns the code into its own sentence. The exceptions are pushes, which the server writes in each device's language, a few config-held legal lines the server sends in both languages at once, and a few owner emails and phone calls ([The server's language](server-language.md)).

## The system in one look

- **Stored**: one catalog per app per language, keyed like English (i18next JSON in the apps, a typed map in `packages/place-profile`, `PUSH_TEXT` on the server). [Where the words live](catalogs.md)
- **Served and edited**: the backend holds a copy of every app's catalogs, staff edit any text in Admin › Translation, and two open functions give an app its texts. [Texts from the backend](backend-texts.md)
- **Picked**: a saved choice or the device, mapped by base language, behind two flags. [How each app picks its language](choosing-the-language.md)
- **Added and shared**: English first, Spanish in the same commit; `deno task sync-shared` copies the console's and the place screen's words to the phone. [Managing translations](managing-translations.md)
- **Held**: `deno task check-glossary`, `sync-shared:check`, `token-parity --strict` and each app's catalog tests. [Managing translations](managing-translations.md)

## Topics

- [How each app picks its language](choosing-the-language.md)
- [Where the words live](catalogs.md)
- [Texts from the backend: Admin › Translation](backend-texts.md)
- [Managing translations: adding, syncing, checking](managing-translations.md)
- [The glossary: words that stay English](glossary.md)
- [The server's language: refusals, pushes, legal lines](server-language.md)
- [The Spanish the product uses](spanish-words.md)
