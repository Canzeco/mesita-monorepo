# A3.1 Languages: the glossary and the guest app

How the glossary keeps product words English in every catalog, how the phone app picks the guest's language, and the language of a push. The base rules, the flags and the namespaces are [A3. Languages](languages.md).

## The glossary

**The glossary** is `assets/i18n/glossary.json`. Its `terms` are the product words that stay English (Home, Search, Pay, Bookings, Me, Tickets, Credits, Buy Credits, Pay Bill, Prepay, Checkout, Small, Medium, Big, Premier Pro, Premier Max, Upgrade, Claim, Referrals and the rest of the list). Every status label of `packages/place-profile/src/lib/ticket-catalog.ts` is also a term, read from the catalog itself, so a new ticket status needs no glossary edit.

**The check** is `deno task check-glossary` (`scripts/check-glossary.ts`), run inside the required "instruction files in sync" job of `rules.yml`. It finds the catalogs itself: every `locales/` directory with an `en.json` under `apps/*/src` and `packages/*/src`, plus place-profile's flat map in `src/i18n/catalog.ts` and the server's push sentences in `supabase/supabase/functions/_shared/notifications/push-text.ts`. A new language file or a new app's catalog is checked the day it lands. It fails when:

- a term that stands in a key's English value is missing, letter for letter, from that key's translation; the line names the file, the key and the term;
- a translation lacks a key English has, or has one English lacks (i18next plural suffixes are set aside, since Spanish has `_many` and English has not; an `_other` English has must stay);
- an exception excuses nothing.

A term counts as a whole word in the same capitals: `Pay` is in `Pay Bill` and in `Pay {pay} · Recibe {get}`, and not in `Prepay` or in "you pay at the table". So a capitalised term stays English even inside a sentence, and the everyday lower-case word is free to translate.

**To add a term:** add it to `terms`, run `deno task check-glossary`, and set every translation it names to the English word.

**To excuse one line:** add `{file, key, term, reason}` to `exceptions` in the same file. The exceptions cover lines where the word is not the product term: for example the phone's `search.placeholder`, web-landing's `guest.search.placeholder`, and the pushes `reservation.confirmed` and `reservation.place_cancelled`, where Confirmed and Cancelled are verbs ("Confirmed your table."), not ticket statuses. An exception is keyed by file, key and term, not by sentence, so an edit that turns such a key back into the status passes unnoticed.

## The place screen

The package's components read their sentences from place-profile's catalog (`src/i18n/catalog.ts`): the Overview, Reviews, Social and Menu empty states, the Off sheet lines and the paused-Prepay line, "Couldn't create this profile", the Menu tab's Soon lines, the menu reference note, the reviews privacy hint, and Buy Credits' How it works (leads, steps, note), its notices, its confirmation, the Full sheet and the receipt labels.

- The catalog's type lists every key in every language, so a key missing in one language fails the package's typecheck. The phone's generated copy is kept in step by sync-shared.
- The Business Console's preview wraps the screen in the language provider, so it follows the console's language.
- Buttons, tiles, tab names, box titles, statuses and product names stay English. So do Sold out, Processing, Pay, Get and the voucher names.
- The shared `lib/` files that other screens also read take the guest's language as an argument and read the same catalog through `placeProfileWord(locale, key)`: `credits-help.ts`' `creditsHelp(locale)` (the in-person note, the How credits work rules, the line under the offers, Settings › FAQs), and `offers.ts`' locked offer reasons, the row's split line, bonus waits, the place's credit line, the receipt's ready and bonus lines and a voucher ticket's Available words. With no locale they read English; the constants `IN_PERSON`, `CREDITS_FOOTER`, `CREDIT_RULES` and `CREDITS_FAQS` are the English.
- Prepay's How it works titles its Wait scene from `prepaySceneWait`, with the bare wait from `bonusWaitSpan(sec, locale)` ("Espera 3 horas"). Its Pay and Get titles and the Credits label are glossary words.
- The paused-Prepay note reads the catalog (the row hands its catalog key, `noteKey`). The reservation form's field hints are the `bookings.reserve.*` keys.

## The phone app

**How mobile picks the language.** The flag and the language are the profile's: `consumer-profile-get`'s `flags.guest_language` and `locale` ride on the cached profile (`src/features/auth`).

- Off, the app reads English and Settings has no Language row.
- On, the language is the saved `consumers.locale`; else the phone's first language that has a catalog, read with expo-localization's `useLocales` (`en-*` English, `es-*` es-MX, `pt-*` pt-BR); else English (`src/lib/i18n/language.ts`).
- The root layout mounts `useFollowLanguage` (`src/features/settings/language.ts`), which switches i18next. Any session with a guest row follows the flag, anonymous and onboarding included.
- Settings › Language sits under Phone (`language-row.tsx`): Device language, English, Español, Português (Brasil), in the phone's own picker laid over the row. A tap switches the app at once, then saves `locale` through `consumer-profile-update` (Device language saves null). Saves run one after the other; if the last one is refused the app goes back to the locale the server last kept, with an alert.
- The cached profile is persisted, so after the flag is turned off a cold start reads the last language until the profile is read again.

## Pushes

**The sentences.** Every push sentence lives in `_shared/notifications/push-text.ts` in `en`, `es-MX` and `pt-BR`: the reservation sentences, the Premier renewal sentences (`{tier}` Pro or Max, `{date}` the day in the device's language), and the credit and bill-paid sentences with `{amount}` and `{bonus}` filled from `moneyLabel`, so an amount always reads MX$ or US$, never a bare \$. The place's name is the title and is never translated. The bonus sentence says "in 3 hours" and must move with the credit flow's bonus delay.

**The language.** The sender (`_shared/notifications/push.ts`) follows the `guest_language` flag, which is on ([A3](languages.md)): off, every push is English. On, each device's copy is in the guest's saved `consumers.locale`, read with `readGuestLocale` only after a send is claimed; else in the device's own language, `consumer_push_tokens.locale`; else English. One Expo request carries every device's copy in its own language, so two phones of one guest can read two languages.

**When the phone registers** (`registerPush` in `apps/mobile/src/lib/push.ts`, called from `features/notifications/push.ts`), it sends the device's language with the same pick the app's catalogs make.

- A member (an account past onboarding) whose phone already allows notifications sends its token without a tap: when the app starts, when they sign in, when the app comes back to the front (so notifications turned on in the phone's Settings register without a relaunch), when the phone's languages change and when the push service rolls the token. It sends once per token and language per run.
- The system's permission prompt appears only on Notifications' Allow notifications, so a guest who said no is not asked again. That button shows only while the phone can still ask: with notifications on it is gone, and after a no, Notifications says they are off and opens the phone's Settings.
- A tapped push opens Me › Notifications, from a running app or a cold start once the member is in. The push itself carries no link.
- Notifications' seen mark is kept per guest id, so the next account on a phone starts its own.
- A failed registration, or a failed Allow notifications, is reported to Sentry as `push_register` with its reason in `code`.
- Sign-out unregisters the install after any registration already sent, drops the ones still waiting and sends none until the session is gone. The server keeps no token of the member who left, and the next member registers again.
- `consumer-push-register` stores the language as en, es-MX or pt-BR (`es-*` es-MX, `pt-*` pt-BR, `en-*` en, anything else empty); the column only holds those three or null. A token from a build that sends no `locale` holds null, so that device reads English unless the guest saved a language.
