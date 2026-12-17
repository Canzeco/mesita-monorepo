# The server's language: refusals, pushes, legal lines

Edge Functions do not translate their answers. No function reads a request's Accept-Language. A function answers in English with a stable machine `code`, and the client turns the code into a sentence from its own catalog, in its own language. The server writes words in a reader's language only where no client catalog can: pushes, a handful of legal lines held in config (sent in both languages at once for the client to choose), and the few owner-facing texts and phone calls listed under [Other words the server writes](#other-words-the-server-writes).

## Refusals: an English sentence and a code

A refusal carries `ok: false`, a `code` and an English `error` sentence. The bill functions, for example, build theirs with `billRefusal` from the `REFUSALS` table in `supabase/supabase/functions/_shared/bills/pay-bill-refusals.ts`. The client keys its catalog by the code:

- The phone app maps codes to catalog keys with `catalogMap` (`BUY_REFUSAL`, `GIFT_LINK_REFUSAL` in `apps/mobile/shared/src/features/pay/api.ts`; `GIFT_REFUSAL` in `features/wallet/api.ts`).
- The waiter page reads `refusal.<code>` through `refusalText` (`apps/web-service/src/i18n/words.ts`).

A code the client's catalog lacks reads the server's English sentence. So a new refusal code works in English the day it ships, and is translated when a client adds its key.

## The stored language

Two columns hold a language: `en`, `es-MX` or `null`. Their CHECKs (`consumers_locale_known`, `consumer_push_tokens_locale_known`) also allow `pt-BR`, from when Mesita had Portuguese. They stay as they are on purpose: no function writes it, and a row that held it would read as English, so narrowing them would be a schema change that protects nothing.

- **`consumers.locale`**: the guest's own choice. `consumer-profile-update` writes it; `pt-BR`, which older phone builds send, is stored as `en`; any other value is a 400 that writes nothing, and `null` means "follow the device". `consumer-profile-get` returns it with `flags.guest_language`. The valid codes are `GUEST_LOCALES`, read by `guestLocaleOf`, in `_shared/consumers/consumer-doc-patch.ts`.
- **`consumer_push_tokens.locale`**: the language a phone registered with. `consumer-push-register` takes `{ install_id, token, locale? }` and stores the locale through `pushLocaleOf` (`_shared/notifications/push-text.ts`): `es-*` is `es-MX`, `en-*` and `pt-*` are `en`, and anything else is `null`. A build that sends no locale stores `null`.

The phone sends its locale from `registerPush` (`apps/mobile/shared/src/lib/push.ts`), using the same `deviceLanguage` pick as its catalogs. It registers again when the phone's languages change. When and how a phone registers is [Notifications](../notifications/notifications-and-push.md).

## Pushes

**The sentences** live in `_shared/notifications/push-text.ts`: one flat catalog per language (`PUSH_TEXT`), with exactly English's keys, read by `pushText(locale, key, values)`. They cover reservations, credit arriving and its bonus, a paid bill, Premier renewals and endings, and the bid pushes a place's team receives. A push about a place carries the place's name as its title, never translated. A key ending in `.unnamed` is the body when the name is missing and the title is "Mesita". Slots are filled by the caller: `{amount}`, `{bonus}` and `{credit}` with `moneyLabel`'s text (MX$ or US$ in front), `{date}` written in the device's language (`dateLocale` in `_shared/core/money-label.ts`), `{tier}` with Pro or Max. The bonus sentence names its wait in words, so it must change if the credit flow's bonus delay changes. `check-glossary` reads this file beside the apps' catalogs.

**The language of each push.** The one sender is `_shared/notifications/push.ts`. For each device:

1. If `guest_language` is off: English.
2. Else the guest's saved `consumers.locale`, read with `readGuestLocale` only after a send is claimed.
3. Else the device's own `consumer_push_tokens.locale`.
4. Else English.

This is `pickPushLocale`. The message is built once per language, and one Expo request carries every device's copy, so two phones of one guest can read two languages. Pushes to many members at once (a place's team, for bids in `_shared/wallet/bid-team-push.ts`) read every member's saved locale together through `membersLanguages`. The rows in Me › Notifications are not built here: each app builds them from the row's payload in its own catalog.

## Legal lines from config

Some sentences belong to a lawyer, not to the catalogs, so they are data. `money_config.checkout_copy` holds four lines, each in English (`en`) and Spanish (`es`), defined with their defaults in `_shared/wallet/checkout-copy.ts` and edited in Admin through the `checkout_copy` config section:

- `no_refund` and `invoice`: the two lines a guest reads on Buy Credits and on the voucher ticket. The offer reads (`consumer-vouchers-list`, `consumer-place-get`) and `consumer-wallet-get` carry them.
- `staff_refund`: what an owner reads where a voucher refund would be, on the Business voucher row.
- `place_no_refund`: the line for what a place pays Mesita (adding a place, Premier, an upgrade, a renewal).

The server sends both languages; the client picks. `checkoutLines` (`packages/place-profile/src/lib/credits-help.ts`) reads Spanish for any `es-*`, else English. The phone's Business screens pick `es` for a Spanish locale and `en` otherwise.

A read never refuses on this copy: a missing, empty or malformed line reads its default. A write that would store one is refused.

## Other words the server writes

Each of these keeps its own words beside its code, in both languages unless noted, and picks the language its own way:

- **The credit request questionnaire** (`_shared/business/credit-questionnaire.ts`): the questions, hints and refusals an owner reads when asking for a credit line. The console sends its language in the request body as `lang`; `questionnaireLanguage` reads it (`es-*` is `es-MX`, else English). Answers are stored in English and matched by key, so a stored request replays in any language. See [Credit lines](../credit-lines/request-a-credit-line.md).
- **The credit-line decision email** (`CREDIT_LINE_EMAIL_TEXTS` in `_shared/admin/credit-line-notify.ts`) and **the team invite** (`_shared/business/invite-email.ts`): neither stores a language, so each follows the place's currency: MXN reads `es-MX`, anything else English.
- **The debt Checkout's lines** (`_shared/business/commerce-debt.ts`): the names of the debt, the card fee and the late charge on Stripe's page, in the `lang` the console sends.
- **The claim call** (`_shared/business/place-call-code.ts`): the code is spoken in Spanish (`es-MX`, voice Polly.Mia) to a Mexican number (+52) and in English otherwise.
- **The reservation agents**: every date and time an agent says aloud is Mexican Spanish, on the place's own clock (`esDate` and `esTime` in `_shared/reservations/es-speak.ts` take the place's zone), whatever the guest's language. See [Voice agent](../voice-agent/README.md).

## Dates

A date the server writes into a sentence uses `dateLocale(locale)` (`_shared/core/money-label.ts`): the locale when the runtime accepts it, else `en-US`, so a bad tag never throws. The phone does the same with `dateTag` (`apps/mobile/shared/src/lib/i18n/date-tag.ts`).
