# The glossary: words that stay English

The glossary is the list of product words that read the same English word in every language. It exists so a guest, an owner and a waiter use one name for one thing whatever language their phone is in: the tab is **Pay** in Monterrey and in São Paulo. The file is `assets/i18n/glossary.json`; a required CI check holds every translation to it.

## What stays English

- **The glossary's `terms`**: Home, Search, Pay, Me, Tickets, Offers, Credits, Buy Credits, Pay Bill, Prepay, Checkout, Welcome, Small, Medium, Big, Sold out, Premier Pro, Premier Max, Upgrade, Claim, Referrals, Onboard.
- **Every ticket status label** in `packages/place-profile/src/lib/ticket-catalog.ts` (Pending, Confirmed, Cancelled, Refunded, Taken back, Sent…). The check reads them from that file, named by the glossary's `ticketStatusLabels`, so a new status needs no glossary edit. See [Tickets](../tickets/README.md).
- **Navigation, buttons, tab names, box titles and product names** in every app, by house style, whether or not they are listed. On the waiter page that includes every button, the step bar (Guest, Bill, Payment, Receipt) and the bill's states (Paid, Ready, Waiting, Confirming…), which are English literals in the components rather than glossary terms.
- **Names**: a place's name (a push's title included) and people's names.

Everything else that explains (hints, empty states, errors, confirmations, legal lines) is translated.

## The other keys of glossary.json

- **`productNouns`**: how each product noun is spelled, capitals included (Credits, Voucher, Buy Credits, Pay Bill, Credit Account, Credit line, Ticket, Premier, Referral). Admin's Brand page prints this list.
- **`actionNames`**: the display name of each action colour in `assets/brand/brand.json` (`buy-credits` is Buy Credits, `pay-bill` Pay Bill, `reserve` Reserve, `business` Mesita Business). Admin's Brand page reads it.
- **`failureLines`**: a note, not checked. A Business page's load-failure line names the page by its English name in every language ("Credit no cargó."), even where the same word in a sentence is translated.
- **`exceptions`**: the excused lines (below).

## The check

`deno task check-glossary` runs `scripts/check-glossary.ts` inside the "Check the words that stay in English" step of the required job in `.github/workflows/rules.yml`. Its tests are `scripts/check-glossary.test.ts`, run by `deno task test:rules`.

It finds the catalogs by itself, so a new app's catalog or a new language file is checked the day it lands:

- every `locales/` directory under `apps/*/src` and `packages/*/src`, or folder inside one, that holds an `en.json` (every other `.json` beside it is one language);
- place-profile's flat map, `packages/place-profile/src/i18n/catalog.ts`;
- the server's push sentences, `supabase/supabase/functions/_shared/notifications/push-text.ts`.

It fails when:

1. A term that stands in a key's English value is missing, letter for letter, from that key's translation. The line names the file, the key and the term.
2. A translation lacks a key English has, or has a key English lacks. Plural suffixes are set aside first, since Spanish and Portuguese have `_many` and English has not; but an `_other` English has must stay.
3. An exception excuses nothing, or lacks a file, key, term or reason.
4. A term is listed twice, or has spaces around it.

**A term counts as a whole word in the same capitals.** `Pay` is found in "Pay Bill" and in "Pay {pay} · Recibe {get}", and not in "Prepay" or in "you pay at the table". So a capitalised product word stays English even inside a sentence, and the everyday lower-case word is free to translate.

## Changing the list

- **To add a term**: add it to `terms`, run `deno task check-glossary`, and set every translation it names back to the English word.
- **To excuse one line**: add `{file, key, term, reason}` to `exceptions`. Use it only where the English word is not the product term. The current exceptions are of four kinds:
  - a verb, not a status: the pushes `reservation.confirmed` and `reservation.place_cancelled` ("Confirmed your table.", "Cancelled your table."), and phone keys such as `pay.guest.confirmedByStaff`, `tickets.entry.giftOut` and `bookings.event.calling`;
  - another thing with the same English word: the saved address kind `home.location.kind.home` (the guest's house, not the Home screen);
  - the everyday word at the start of a sentence: the phone's and the guest web's search placeholders and labels ("Search places…" reads "Buscar lugares…"), several `pay.*` lines that begin with "Pay";
  - "Credits" or "Pay" inside a longer explanation in place-profile's FAQ and rules text.

An exception is keyed by file, key and term, not by sentence. An edit that turns an excused key back into the product term passes unnoticed, so review an excused key's change by eye.
