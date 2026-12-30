# Texts from the backend: Admin › Translation

Pato, 2026-12-18 (MESITA-7420): the text of an app is not fixed inside it. It comes from the backend when the app loads, and staff change it in Admin without a release. This page is how that works. Where each sentence starts its life is [Where the words live](catalogs.md).

## The two layers

- **The repo's catalogs are the first version.** Every sentence is still written in its app's catalog, in English and Spanish, in the PR that adds the screen. `deno task sync-shared` copies all of them into `supabase/supabase/functions/_shared/texts/catalogs.ts`, flat (`pay.payBill`), so the backend holds every text of every app. CI refuses a stale copy.
- **`public.app_texts` holds only what an admin changed**: one row per app, key and language. No row means the repo's text stands, and deleting a row gives it back.

What an app shows is the first with the second on top. A saved text wins over a later change of the same key in the repo, until somebody presses Reset. A saved text is left out, and the repo's shown, when its key is gone or its slots no longer match the ones the code fills, so nobody ever reads a raw `{{slot}}`.

There are eight apps of texts: `phone` (Mesita App), `wallet` (the few sentences Mesita Wallet says its own way, MESITA-8178), `web` (Mesita Guide), `business` (the Business Console, and the phone's Business side), `service` (the waiter page, MESITA-7449), `go` (Mesita Go, MESITA-8182), `place`, the place screen every app draws, which is edited once, and `checkout`, the four legal lines no app's catalog holds ([The server's language](server-language.md)). Admin itself is not in the system.

## The functions

| Function | Who | What |
|---|---|---|
| `consumer-texts-get` | Mesita App, Mesita Wallet, Mesita Guide and Mesita Go | that app's texts and the place screen's, in both languages; Mesita Wallet gets Mesita App's too. Mesita Go gets its own alone |
| `business-texts-get` | the Business Console | its texts and the place screen's |
| `service-texts-get` | the waiter page | its texts |
| `admin-texts-get` | Admin | every text of one side with its original and when it was changed |
| `admin-texts-save` | Admin | saves a batch, all or nothing |
| `admin-texts-translate` | Admin | drafts Spanish with the model; saves nothing |

The three reads ask nobody to sign in, because a sign-in screen has text too, and they name no guest and no place. Each answer carries a `version`; a caller that sends the version it holds gets `unchanged: true` instead of the texts. A read that fails is an error, never an empty answer, so the app keeps the texts it has.

## How an app shows them

An app always has words, because its catalogs ship inside it. The answer only changes some (`packages/place-profile/src/lib/app-texts.ts`, the same code for every app): a served text is used when this build has its key, the text is not blank and it fills the same slots; anything else keeps the app's own sentence. The used ones are written into the app's catalogs, so every screen reads them with no change of its own.

**The guest web** (MESITA-7422) asks on its server, in `apps/web-landing/src/i18n/server-texts.ts`, and keeps the answer in memory for 30 seconds: a text saved in Admin is on the page at the first load after that. A page waits 1.5 seconds at most; a slow or failing backend shows the last answer, or the build's own words. Only the texts that differ from the build travel to the browser, with the page, so the server's page and the browser's say the same words from the first frame. Page titles read them too; the card a shared link draws stays in English, from the code.

**The Business Console** (MESITA-7424; `apps/web-business/src/i18n/server-texts.ts`) does the same as the guest web with `business-texts-get`: its own words, the place screen's in the preview, and the sentences its server writes. The sign-in page stays static and is built again at most once a minute, so a change there shows a minute later, at the second load.

**The waiter page** (`apps/web-service/src/i18n/server-texts.ts`) does the same with `service-texts-get`, and **Mesita Go** (`apps/web-go/src/i18n/server-texts.ts`) with `consumer-texts-get`.

**The phone** (the guest app, MESITA-7423; `apps/mobile/shared/src/lib/i18n/served-texts.ts`) keeps the last answer on the device. At launch it shows that copy, with or without a connection, then asks with the version it holds, and again when it comes back to the front after five minutes. A newer answer is drawn at once and kept. A call that fails changes nothing. The first build that can do this is the first one made after MESITA-7423; older installs keep the words they were built with. Mesita Wallet asks as `wallet` and shows Mesita App's texts, with its own over the few sentences it says its own way (`locales/wallet/`). A change to one of those on App never reaches it; a change on Wallet does. Its builds made before MESITA-8178 keep the sentences they shipped with. Mesita Business on the phone, the website's twin catching up (MESITA-7577), reads only its own for now.

## The page

Translation has one page per app: **App** (Mesita App, the place screen every app draws, and the checkout's legal lines), **Guide** (Mesita Guide, mesita.ai, MESITA-7501), **Wallet** (Mesita Wallet's own sentences), **Business**, **Service** (the waiter page) and **Go** (Mesita Go). A text two apps share is edited once: the place screen's and the ones Mesita Wallet shares are on App, and Wallet's page says so.

**Every app or surface with words has its page** (Pato, 2026-12-30, MESITA-8178): the PR that makes a new one adds its catalog to `scripts/sync-shared.ts`, its app to `app_texts`, and its page here. None is added before it has texts. Each page is one table: the key, English, Spanish, and the row's actions, with a section picker (the first word of the key), a search and filters:

- **Missing**: no Spanish yet.
- **English changed**: the English is not the one the Spanish was written from. **Keep** confirms the Spanish as it is; Translate writes a new one.
- **Same as English**: both read the same. Many do on purpose, such as the bottom menu ([The glossary](glossary.md)): a Spanish cell that holds English is as good as any other and is never called missing.
- **Edited**: an admin changed it.

**Translate** asks the model for one text; on Missing and English changed one button does the whole list (never on Same as English, MESITA-7437). The model is the Enricher's (`models_config`), told the house style ([The Spanish the product uses](spanish-words.md)), the words that stay English and the slots. A draft sits in its box unsaved until a person reads it and presses Save.

## What a save refuses

Nothing of a save lands when one of its texts (`_shared/texts/rules.ts`):

- is blank, or longer than 2,000 characters;
- loses, renames or adds a slot or a tag (`{{time}}`, `{amount}`, `<b>`), or loses its MX$ or US$;
- is a translation that changes a glossary word or a ticket status its English has, unless the glossary lists that key as an exception;
- was changed by somebody else since the page read it (409, reload).

A `checkout` line is a lawyer's sentence, so it keeps no product word in English; instead it is one line of at most 300 characters with no hidden character.

The same rules judge a draft, and the model gets one more try at one that breaks them.
