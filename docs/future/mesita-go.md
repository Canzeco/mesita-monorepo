# Mesita Go

**State: designed, not built.** This page is Pato's direction of 2026-12-30, by voice (MESITA-8159). There is no code, no address and no price. A line marked **Suggestion** is the writer's.

## What it is

One web address for vouchers and reservations, meant to be `go.mesita.ai`. Someone who has never used Mesita can buy a voucher or ask for a reservation there, without an account.

## The two doors

The first page is one short, designed page with two entries, **Vouchers** and **Reservations** (Pato, 2026-12-30: "go.mesita.ai (vouchers, reservations)"). Each is done on this website. A shared link opens its own door and never this page: a voucher link opens that place's voucher.

**Share and gifts never pass through Go.** A shared place and a gift go direct to the app (MESITA-8160).

## How it would work

### A voucher

The person picks the amount and pays with a card. **Suggestion:** no account is asked for first. The voucher is tied to the email they pay with, a receipt carries a link to claim it, and that link works from any account they sign in with later, so a voucher bought with one email is never lost to another.

### A reservation

The person picks the day, the time and how many people, and leaves a name and a way to confirm. **No payment and no deposit, ever.** **Suggestion:** the request is sent once they confirm, and does not wait for the app, because a table nobody asked for is a table lost.

## Bots

**Vercel BotID guards the reservation** (Pato, 2026-12-30). A reservation costs nothing to ask for, and each one makes Mesita call a restaurant, so a bot could flood real places with false tables. No other captcha service is added: mesita.ai already runs on Vercel.

- **The person sees nothing.** BotID is a check in the background, with no puzzle.
- **It has two halves.** The page lists the protected request (`initBotId`), and the server asks for the verdict (`checkBotId`) before it does anything else. A bot is refused before a ticket exists or a call is made.
- **The check runs on Vercel, so the request must pass through Go's own server.** An Edge Function in Supabase cannot ask BotID. Go's server checks, then calls the function, and the function must refuse a reservation without an account from anyone else; otherwise a bot skips the page and calls it directly.
- **It has two levels.** Basic is free. Deep Analysis is paid by the check. Start with Basic.
- **It is one wall, not the only one.** **Suggestion:** keep a limit of reservations for each contact, each address and each place, and make the person confirm before any call goes out.

A voucher needs it less, since a bot would have to pay. **Suggestion:** guard its checkout too, against people testing stolen cards.

## What exists today

- **A gift link** shows the gift on mesita.ai and is taken in the app ([Links](../links/README.md)).
- **A place link** shows the place on mesita.ai, and opens the app on phones that support it.
- **Reserving and buying** need the app and an account. mesita.ai could sell a voucher without an account until 2026-12-29, when it was removed (MESITA-8147).

## What is missing

- The address and its site, with the page of two doors.
- A link for a voucher and one for a reservation. Neither exists.
- A reservation without an account: who the restaurant asks for, how the guest hears the answer, and how it reaches their account later. Every reservation today belongs to one ([Reservations](../reservations/README.md)).
- A voucher without an account, brought back with a way to claim it.
- BotID, which no Mesita site uses yet.

## Open questions

- Does a person confirm a web reservation by email, by WhatsApp or by a code?
- Which app does a shared link offer someone who has none: Mesita or Mesita Wallet?
