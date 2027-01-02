# Mesita Go

**State: approved by Pato on 2026-12-30 (MESITA-8172), being built door by door.** This page is what every door shares. Each door has its own page, and a builder reads this one and that one, nothing else. The fraud limits are numbers kept out of this public repo: they are in the issue and, once built, in Admin.

## What it is

One website, `go.mesita.ai`, where someone who opens a link finishes one task in the browser, with no app and no menu. Mesita App stays the home of whoever is signed in. Mesita Service, the waiter's app, stays a separate app.

| Door | Address | Who it is for | Waits for email |
| --- | --- | --- | --- |
| [Premier](go-premier.md) | `/premier` | Anyone who wants a place to be Premier | No |
| [Vouchers](go-vouchers.md) | `/vouchers` | Someone who wants to prepay a place | Yes |
| [Gifts](go-gifts.md) | `/g/<key>` | Someone who was sent credit | Yes |
| [Add a Place](go-add.md) | `/add` | Someone who wants a place on Mesita Guide | No |
| [Reservations](go-reservations.md) | `/reservations` | Someone who wants a table | No, a code by text |

Premier and Reservations are built, both closed; Vouchers, Gifts and Add follow in that order. Pato moved Reservations forward on 2027-01-02 (MESITA-8275). A shared place never passes through Go: it opens the app.

**There is no cart.** Every purchase is its own. All doors share one frame and one payment step.

## Switches

Each door has a switch on the server (`feature_flags`: `go_premier`, `go_vouchers`, `go_gifts`, `go_add`, `go_reservations`), read by `consumer-go-doors-get`. A closed door says so and takes nothing. The switch is read when a purchase starts, never after: a purchase already paid always finishes. A failed read counts as closed.

**The front page** shows only Vouchers and Reservations, as Pato set, and only the ones that are open. While neither is, it forwards to Mesita Guide. Its doors lead to Mesita Guide showing the places that offer that task; picking one opens Go with it chosen. An address with no place, a wrong place or a place that does not offer the task says so and leads to the same list, never to an empty form.

## The frame

- A phone first. One centred column of at most 480 px. From top to bottom: the place (photo, name, area), what the person gets and for how much, only this step's fields, one main button that names the action and the amount, then the terms and help in small text.
- One step a screen. The browser's Back goes to the step before with nothing lost.
- The look is [the design system](../design/design-system.md): paying is the dark capsule, any other main action the pink one. No new colour, font or corner.
- The language comes from the link, else from the browser, with a switch that keeps what was typed. Every price carries its currency.
- Visible labels, targets of 44 px or more, an error tied to its field and read aloud, focus on each new step's heading, waits announced, and no motion for whoever asks for none.
- A door's first screen shows its content in 2.5 seconds on a mid-range phone on 4G and loads at most 200 KB of script, measured before it opens.

## Opening and closing

A button that leads to Go opens it in a new tab; the page behind stays and reads its state again. From a phone app Go opens over the app. A browser inside another app that cannot open a tab opens Go in the same one, with a link back. The last screen says "Back to Mesita" inside the app, "Back to" the place in the same tab, or "You can close this tab".

Links must work inside the browsers of WhatsApp, Instagram and Facebook, on an iPhone and an Android: the code, the card, the bank's check and the way back are tried by hand there before a door opens.

## Paying

The server sets every price and Stripe's own page takes the money. Written before the first door opens: loading, declined, the bank's check closed or late, connection lost after paying, paid and still arriving, tapped twice, price changed, someone else already paying. Every failure says "You were not charged" or "We are checking your payment. Do not pay again." Opening the link again resumes the purchase and never starts another.

Stripe is given a return address on Go's exact host and exact path. The general rule for `*.mesita.ai` is not widened.

## Who the person is

**An email code or a phone code.** A code from Supabase Auth (six digits by text, eight by email) signs the person in or makes the account; there is no password and nobody reads "create an account". The phone code is built, for Reservations; email waits for a sender. Email is first, "Use my phone number" is a text button beside it, and someone with Google or Apple taps "Open Mesita". A person who types a new email may end with a second account; accounts are not merged.

- **Leaving to read the code loses nothing.** Go's cookie keeps the choices for 24 hours.
- **How long Go remembers someone:** at most 24 hours, in a cookie the page's scripts cannot read.
- **Nobody pays or claims into another person's account unseen.** Beside the main button every signed-in step says "As" and the name, with "Not you?".
- **Codes have limits** an email, an address and a day. Owners' codes have a count of their own, decided by what the server knows (that email already has a seat at a place), so guests can never lock owners out.
- **"Continue with email" comes to Mesita, Mesita Wallet and app.mesita.ai** before Go offers the email code, so an account made in Go opens there.

**The pass.** Someone signed in on another Mesita app stays themself in Go for Premier, Add and gifts. The app asks the server for a pass: random, stored as a hash, for one person, one task and one place or gift, good for 5 minutes and once. It travels after the `#` of the address, so no server logs it, and leaves the address before any other script loads. Go trades it by a POST from its own page. It never becomes a session and never replaces another person already signed in without asking. A used or late pass is not an error: Premier and Add sell with no buyer named, gifts ask for a code. It is proved with an account that has only a phone before any button uses it.

## Bots

- **Vercel BotID, Basic,** checks a reservation (Pato), a voucher purchase and an Add start. The person sees nothing. It runs only on Vercel, so the request passes through Go's own server, which then calls the Edge Function.
- **Go's server proves itself** to the functions with a secret, and only then is the visitor's address it sends believed. Two secrets can be valid at once, so one can be changed without a cut. No address, no start.
- **They slow robots; they are not the wall.** Money and calls are limited inside the functions, for every caller.
- A person refused is told so and offered the app.

## Email

Vouchers and gifts wait for a sender, and reservations will tell their answer by email once there is one: its account, key and domain are Pato's to set. The check is that a code and a link reach Gmail, Outlook and iCloud in under a minute. With no sender the server refuses to sell a voucher.

## Opening a door, and closing the old one

1. Today's numbers for that task are written down, with a target and a stop rule. Go must need fewer taps than app.mesita.ai, sign-in included, or its page is redesigned.
2. Five people who have never seen it can say what they get, at which place and what happens next, before paying.
3. The door opens. Admin counts opened, started, done and refused, by where the person came from, with no personal data. Errors carry a request id.
4. The old screens of Premier, Add and the gift claim leave in a later change: after two weeks open, 20 real completions, a finish rate no worse than the old one and no open failure. Old screens stay reachable while a door is closed. Vouchers and reservations leave nothing: the apps keep both.
5. Eight weeks after opening, Pato sees the numbers and decides: keep, change or close.

Before a phone app opens Go for a purchase, Apple's and Google's current rules are read and a decision is written for that door. A switch on the server can send phones back to their own screens.

## When it breaks

One page of what to do, with each door's switch, and alerts for: paid and not credited after 5 minutes, codes or link emails failing, disputes past their limit, and Go's secret refused.
