# Loyalty cards

**State: designed, not built.** This page is Pato's direction of 2026-12-22, by voice. It is a design only: no code, no price, no date. It replaces the earlier plan, where the card was a web page and its reward was always credits.

## What it is

A free loyalty card for one place, kept in the guest's Apple Wallet or Google Wallet. It carries that place alone: no Home, no Search, no other places. So a place can hand it out without sending its guests to its competitors.

It is a go-to-market door. A place that is not ready to take prepayments can still say yes to a free card, and Mesita gets in.

## It starts as a visits card

The place sets two things: how many visits, and the gift. For example, five visits and one gift. The guest collects a visit each time they come, and the gift when the card is full.

This replaces the old rule that the reward is always credits and never a product, "not even for visits". Pato's reason: a visit gives the guest a reason to show the card even when they are not paying with Mesita, and every scan is a guest Mesita now knows.

## How it would work

### The guest

1. **Gets the card** from the place's QR code or link, and adds it to their wallet. No app to download.
2. **Shows the card's code** on each visit.
3. **Sees the visits fill up** on the card, which updates by itself.
4. **Gets the gift** when the card is full, and the card starts again.

### The staff

They scan the guest's code. It is the same scan that takes a payment today ([Pay bill](../pay-bill/README.md)): any phone, no account, no code to type.

### The place

It sets the number of visits and the gift, and puts its logo and colours on the card. It would do this in Mesita Business, under Profile, where **Loyalty card** sits beside **Website** ([Express Website](express-website.md)).

### Mesita

Mesita gets a place that uses it every day, and a pass in each guest's phone. The free card shows a small "Powered by Mesita": under the code on the pass, and at the bottom of the card's page.

## Credits are a switch the place turns on later

The same card can later hold credits: prepayments with a bonus, as [Vouchers](../vouchers/README.md) and [Bids](../bids/README.md) are today. The place turns that on through its Commerce account, in the three steps every place takes: **Sign agreement · Connect Stripe · Request capacity** ([Commerce accounts](../credit-lines/commerce-accounts.md)).

The first pitch to a place does not promise the money layer. It offers a free visits card and nothing else. The switch is there when the place asks what more the card can do.

## Free, with "Powered by Mesita"

The card is free for the place. A place can pay to remove the "Powered by Mesita" line. No price is set. What a place pays Mesita would sit on one page: [Billing](billing.md).

## What a wallet pass allows

As understood, not re-read in Apple's and Google's documents. Check both before any design is final.

**It has:**

- A fixed template of fields, each a label and a value.
- A logo.
- One picture strip. The stamps are a picture, and Mesita draws it again after each visit.
- One QR code, with one line of words under it.
- Links on the back.
- Updates and lock-screen notices, sent by Mesita and only when something really changed.
- Coming forward on the phone when the guest is near the place.

**It does not have:**

- Buttons.
- HTML, or any layout of Mesita's own.
- Buying inside the pass.
- A code that rotates.

So the pass shows and identifies. Anything the guest does, such as buying credits, happens on a page the pass links to, or in the app.

## What exists today

- **The scan.** Staff scan a guest's QR code with any phone, with no account ([Pay bill](../pay-bill/README.md)). Today that code lives in the app and is for paying.
- **Credits at one place**, with a ledger ([Credits](../credits/README.md)), bought as [Vouchers](../vouchers/README.md) or [Bids](../bids/README.md).
- **Commerce accounts** and their three steps ([Commerce accounts](../credit-lines/commerce-accounts.md)).
- **The guest's page for one place in the app.** Its code is called `loyalty-card-screen.tsx`, in `apps/mobile/shared/src/features/wallet/screens/`. That name is old. It is the credits page inside the Mesita app, not this card.

The "Loyalty Cards" of November 2026 was something else: the switch for money back on each bill. It is gone, and the word is banned on screens in favour of Credits ([Banned words](../vocabulary/banned.md)).

## What is missing

- Passes for Apple Wallet and Google Wallet: making them, signing them, and sending their updates.
- A way for a guest to get the card without the app, and to be the same person if they download it later.
- Counting visits, the gift, and marking a gift as given.
- A scan that counts a visit when there is no bill.
- Where the place sets the card up, and the "Powered by Mesita" line a place can pay to remove.
- The switch that adds credits to a card.

## Why it waits

It is out of the MVP (Pato, 2026-12-17), and the direction above is one day old. Nothing here has been tried with a place.

## When to bring it

**Suggestion:** test it with three to five real places before building the passes, and measure one number: scans a week. A card nobody scans is not a door.

## Steps to bring it

1. Read Apple's and Google's rules for passes, and correct the section above.
2. Run the test with three to five places.
3. Lift the ban on the word for this card, or pick another name for screens.
4. Build the pass, the visit scan and the place's setup page.
5. Add the "Powered by Mesita" line and the payment that removes it.
6. Add the credits switch, on the live Commerce steps.

## Open questions

- **Who types the bill amount?** Kept open by Pato. Today the staff's phone sends the bill. On a card that only counts visits there may be no bill at all.
- **What counts as a visit?** A scan alone, or a scan with a bill? One visit a day?
- **Who is the guest behind a pass?** A balance belongs to one person. If they later download Mesita, the card's visits and credits must already be there.
- **Who hands over the gift,** and how do the staff see that it was given?
- **What does the place pay** to remove the line? No price is set.

## Where the drawings are

On the design canvas in Claude, boards "Wallet pass" and "Loyalty pass". They are not in the repo's `designs/` folder yet.

## Where the detail lives

[Pay bill](../pay-bill/README.md) · [Credits](../credits/README.md) · [Vouchers](../vouchers/README.md) · [Commerce accounts](../credit-lines/commerce-accounts.md) · [Express Website](express-website.md) · [Billing](billing.md).
