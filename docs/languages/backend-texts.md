# Texts from the backend: Admin › Translation

Pato, 2026-12-18 (MESITA-7420): the text of an app is not fixed inside it. It comes from the backend when the app loads, and staff change it in Admin without a release. This page is how that works. Where each sentence starts its life is [Where the words live](catalogs.md).

## The two layers

- **The repo's catalogs are the first version.** Every sentence is still written in its app's catalog, in English and Spanish, in the PR that adds the screen. `deno task sync-shared` copies all of them into `supabase/supabase/functions/_shared/texts/catalogs.ts`, flat (`pay.payBill`), so the backend holds every text of every app. CI refuses a stale copy.
- **`public.app_texts` holds only what an admin changed**: one row per app, key and language. No row means the repo's text stands, and deleting a row gives it back.

What an app shows is the first with the second on top. A saved text wins over a later change of the same key in the repo, until somebody presses Reset. A saved text is left out, and the repo's shown, when its key is gone or its slots no longer match the ones the code fills, so nobody ever reads a raw `{{slot}}`.

There are four apps of texts: `phone`, `web` (the guest web), `business` (the Business Console, and the phone's Business side) and `place`, the place screen every app draws, which is edited once. The waiter page and Admin itself are not in the system.

## The functions

| Function | Who | What |
|---|---|---|
| `consumer-texts-get` | the phone and the guest web | that app's texts and the place screen's, in both languages |
| `business-texts-get` | the Business Console | its texts and the place screen's |
| `admin-texts-get` | Admin | every text of one side with its original and when it was changed |
| `admin-texts-save` | Admin | saves a batch, all or nothing |
| `admin-texts-translate` | Admin | drafts Spanish with the model; saves nothing |

The two reads ask nobody to sign in, because a sign-in screen has text too, and they name no guest and no place. Each answer carries a `version`; a caller that sends the version it holds gets `unchanged: true` instead of the texts. A read that fails is an error, never an empty answer, so the app keeps the texts it has.

## The page

Translation has two pages, **Consumers** (phone, guest web, place screen) and **Business**. Each is one table: the key, English, Spanish, and the row's actions, with a section picker (the first word of the key), a search and filters:

- **Missing**: no Spanish yet.
- **English changed**: the English is not the one the Spanish was written from. **Keep** confirms the Spanish as it is; Translate writes a new one.
- **Same as English**: both read the same. Many do on purpose ([The glossary](glossary.md)).
- **Edited**: an admin changed it.

**Translate** asks the model for one text; on the first three filters one button does the whole list. The model is the Enricher's (`models_config`), told the house style ([The Spanish the product uses](spanish-words.md)), the words that stay English and the slots. A draft sits in its box unsaved until a person reads it and presses Save.

## What a save refuses

Nothing of a save lands when one of its texts (`_shared/texts/rules.ts`):

- is blank, or longer than 2,000 characters;
- loses, renames or adds a slot or a tag (`{{time}}`, `{amount}`, `<b>`), or loses its MX$ or US$;
- is a translation that changes a glossary word or a ticket status its English has, unless the glossary lists that key as an exception;
- was changed by somebody else since the page read it (409, reload).

The same rules judge a draft, and the model gets one more try at one that breaks them.
