# Loyalty cards

**State: designed, not built.** The visits card this page used to describe is being built as **Rewards**: how it works is in [Rewards](../rewards/README.md), and nothing about it is repeated here. This page keeps only what Rewards does not build: credits on the card, and a price to remove the "Powered by Mesita" line. One part is built (MESITA-7772): the phone's loyalty card shows a guest's credits and, under them, their stamps at that place, read from two systems that stay apart ([Rewards on the phone](../rewards/guest-page.md#on-the-phones-loyalty-card)). It is Pato's direction of 2026-12-22, by voice. No code, no price, no date.

## Credits are a switch the place turns on later

The same card can later hold credits: prepayments with a bonus, as [Vouchers](../vouchers/README.md) and [Bids](../bids/README.md) are today. The place turns that on through its Commerce account, in the three steps every place takes: **Sign agreement · Connect Stripe · Request capacity** ([Commerce accounts](../credit-lines/commerce-accounts.md)).

The first pitch to a place does not promise the money layer. It offers a free visits card and nothing else. The switch is there when the place asks what more the card can do.

## One scan for the visit and the bill

A Rewards card and Pay Bill use one QR. With Rewards alone, the staff's scan counts the visit. Once the place takes payments, the same scan would also show the bill keypad of [Pay bill](../pay-bill/README.md). Rewards is built so this is possible, and does not build it.

## A price to remove the line

The card is free for the place and shows "Powered by Mesita". Premier removes the line. A place that wants the line gone without Premier could pay for that alone. No price is set. What a place pays Mesita would sit on one page: [Billing](billing.md).

## What a wallet pass allows

As understood, not re-read in Apple's and Google's documents.

**It has:** a fixed template of fields, a logo, one picture strip (the circles are a picture Mesita draws again after each visit), one QR code with one line of words under it, links on the back, updates and lock-screen notices sent by Mesita, and coming forward on the phone when the guest is near the place.

**It does not have:** buttons, HTML or a layout of Mesita's own, buying inside the pass, or a code that rotates.

So the pass shows and identifies. Anything the guest does, such as buying credits, happens on a page the pass links to, or in the app.

## What is missing

- The switch that adds credits to a Rewards card, on the live Payments steps: today the phone only shows the two side by side.
- The bill keypad on a card scan.
- The payment that removes the line.

## Why it waits

Rewards comes first and has not been tried with a place.

## When to bring it

**Suggestion:** after Rewards is on at three to five real places, and scans a week say the card is used. A card nobody scans is not a door.

## Open questions

- **Who types the bill amount?** Kept open by Pato. Today the staff's phone sends the bill.
- **What does the place pay** to remove the line? No price is set.

## Where the drawings are

On the design canvas in Claude, boards "Wallet pass" and "Loyalty pass". They are not in the repo's `designs/` folder yet.

## Where the detail lives

[Rewards](../rewards/README.md) · [Pay bill](../pay-bill/README.md) · [Credits](../credits/README.md) · [Vouchers](../vouchers/README.md) · [Commerce accounts](../credit-lines/commerce-accounts.md) · [Express Website](express-website.md) · [Billing](billing.md).
