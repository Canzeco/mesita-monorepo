# Express Website

**State: designed, not built.** This page is Pato's direction of 2026-12-22, by voice. It is a design only: no code, no price, no date. It was one of the ten [Place modules](place-modules.md) until it got a direction of its own.

## What it is

The place's own website, made from its Mesita profile. One template, filled with what the profile already holds: name, photos, hours, menu, address and links. It is never a site builder: the place does not pick layouts, drag blocks or write pages.

## How it would work

### The place

1. **Turns it on** in Mesita Business, under Profile, where **Website** sits beside **Loyalty card** ([Loyalty cards](loyalty-cards.md)).
2. **Gets a site at once**, at a Mesita address, free. It shows a small "Powered by Mesita".
3. **Changes it by changing its profile.** One source, so the site, the app and mesita.ai never disagree.
4. **Can pay for two things:** its own domain, or removing the "Powered by Mesita" line.

### The place's own domain

The owner searches for a domain, buys it and connects it without leaving Mesita Business. The site is still hosted by Mesita, on Mesita's own hosting. The place pays for the domain. No price is set.

### The guest

They open the site from a search, a link or a QR code, with no account. The site carries four actions:

- **Reserve**
- **Buy Bonus**
- **Bid Bonus**
- **Add to Wallet**, which gives the guest the place's [loyalty card](loyalty-cards.md)

The first three are the place's buttons on Mesita today ([The buttons](../guest-web/discover.md#the-buttons)). Each shows only when the place really offers it.

### Mesita

Mesita gets a place that depends on it for its front door, and guests who arrive at Reserve and at a prepayment from the place's own address. On the free site, "Powered by Mesita" is the way from the place to Mesita.

## Free, with "Powered by Mesita"

| | Free | Paid |
| --- | --- | --- |
| Address | A Mesita address | The place's own domain |
| The line | "Powered by Mesita" shows | The place can pay to remove it |

Both payments would sit on one page, with everything else a place pays Mesita: [Billing](billing.md).

## What exists today

- **The profile**, edited in Mesita Business ([Profile](../business-app/profile.md)).
- **Each place's public page on mesita.ai** ([Guest web](../guest-web/README.md)). It is Mesita's page about the place, inside Mesita's site, with other places one tap away. This would be the place's own site, with no other place on it.
- **Reserve, Buy Bonus and Bid Bonus** on that page and in the app.

## What is missing

- The template, and a site for each place at its own address.
- Searching for, buying and connecting a domain inside Mesita Business, and renewing it.
- The "Powered by Mesita" line and the payment that removes it.
- Add to Wallet, which needs the loyalty card first.
- Reserve and the two bonus buttons working for a guest on a site that is not mesita.ai.

## Why it waits

It is out of the MVP, and the direction is one day old. Its last action depends on the loyalty card, which is not built either.

## When to bring it

**Suggestion:** after the loyalty card, or together with it. They share the place's brand, the same Profile section and the same "Powered by Mesita" line, and the site is where a guest would pick up the card.

## Steps to bring it

1. Decide the template with Pato, from the drawing.
2. Build the site at a Mesita address, read from the profile.
3. Make its buttons work for a guest who is not on mesita.ai.
4. Add the domain: search, purchase, connection, renewal.
5. Add the payment that removes the line, on the Billing page.

## Open questions

- **Who owns the domain** if the place leaves Mesita, and what happens to the site?
- **Who renews the domain,** and what does the guest see if a renewal fails?
- **Which Mesita address** does the free site get?
- **What does a guest do on the site without an account?** Buying credits needs no sign-in on mesita.ai today; reserving does.
- **What do the domain and removing the line cost?** No price is set.

## Where the drawings are

On the design canvas in Claude, board "Express website". It is not in the repo's `designs/` folder yet.

## Where the detail lives

[Mesita Business › Profile](../business-app/profile.md) · [Guest web](../guest-web/README.md) · [Loyalty cards](loyalty-cards.md) · [Billing](billing.md) · [Place modules](place-modules.md).
