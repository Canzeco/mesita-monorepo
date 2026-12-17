# Portuguese

**State: built, live, then removed** (Pato, 2026-12-17: "just leave english and spanish"; MESITA-7237). Mesita speaks English and Mexican Spanish only. The code is deleted, and git still has all of it.

## What it was

**A third language, Brazilian Portuguese (`pt-BR`),** beside English and Mexican Spanish. It followed the same rules as Spanish: explanations were translated, while navigation, buttons, product names and ticket statuses stayed in English.

## Who read it

| Who | What was in Portuguese |
| --- | --- |
| Guests on the phone | The whole app, the pushes, and the iPhone's questions about the camera, location and photos |
| Guests on mesita.ai | Home, a place's page, the Business page and the prices page |
| Owners and teams | business.mesita.ai, the credit request's questions, and the emails about a credit line or an invite, when the place's money was Brazilian reais |
| Waiters | The page that opens when they scan the guest's QR |

The voice agents never had it. They speak Spanish and English.

## How it worked

A phone or browser in Portuguese read it with nothing to set. A guest could also pick **Português (Brasil)** in Settings › Language, and an owner in Account › Language.

## What exists today

- **In git, everything.** The last commit on `main` with all the catalogs is `0e7680303f`. The change that removed them is MESITA-7237, so its diff is the full list of what to put back.
- **In the database, room for it.** The columns `consumers.locale` and `consumer_push_tokens.locale` still accept `pt-BR`. Nothing writes it, and no guest had chosen it on the day it was removed.
- **In the code, a soft landing.** A phone, browser, cookie, link or request that still says Portuguese reads English and is never refused. Older phone builds keep their Portuguese sentences until the guest updates; their choice is stored as English, so their pushes arrive in English.

Brazil and Portugal stay in the phone-number lists, and the Brazilian real in the list of currencies. Those are countries and money, not a language.

## What is missing

- Every sentence written or changed after 2026-12-17. Each one needs its Portuguese.
- A reader of Portuguese who checks the words. No tool can tell that a translation is wrong.
- The lawyer's lines. The no-refund and invoice lines were kept by Mesita's staff in English and Spanish only; Portuguese had a fixed default in the code.

## Why it waits

- **Nobody used it.** Mesita starts in Mexico, and its guests read Spanish or English.
- **It cost something on every change.** Each new sentence was written three times, on the phone, the web and the server.
- **Nobody on the team reads it every day,** so a mistake could stay for months. **Suggestion:** treat that as the real test for any language. Add it when someone can keep it right.

## When to bring it back

When Mesita opens in a city where people read Portuguese, or when enough guests whose phones are in Portuguese arrive. **Suggestion:** look first at the languages of the phones that register, before translating anything.

## Steps to bring it back

1. Read [Adding a language](../docs/languages/managing-translations.md), which lists every place that names the languages.
2. Take the old catalogs from git: `git ls-tree -r --name-only 0e7680303f | grep pt-BR` lists the files, and `git show 0e7680303f:<file>` prints one. The words kept inside code files are in the removal's diff.
3. Put back each language list and picker, and the server's list, emails and pushes. Change the lines that now read Portuguese as English, and their tests.
4. Put back the glossary's excused lines for Portuguese (`assets/i18n/glossary.json`).
5. Run `deno task check-glossary`. It names every key that was added or removed since. Translate the new ones, and look again at sentences whose English changed, which no check reports.
6. Run `deno task sync-shared`, so the phone gets the shared words.
7. Have a reader of Portuguese go through every screen.
8. Ship the server first, then the web, then a new phone build. No migration is needed while the two columns still accept `pt-BR`.
9. Delete this file and its row, and say it is live in [Languages](../docs/languages/README.md).

## Open questions

- Would it be Brazil's Portuguese only, or Portugal's too? The old one served both with Brazil's words.
- Who checks the words, and keeps checking them?

## Where the detail lives

[Languages](../docs/languages/README.md) · [How each app picks its language](../docs/languages/choosing-the-language.md) · [The server's language](../docs/languages/server-language.md).
