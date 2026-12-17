# Loyalty cards

**State: designed, not built.**

## What it is

A loyalty card that belongs to the restaurant, not to Mesita. It lives at `card.mesita.ai/<place>`, on a page with the restaurant's own brand. There is no search bar and no other restaurant on it, only a small "Powered by Mesita" at the bottom. So a restaurant can hand it out without sending its guests to its competitors.

The guest scans a QR code and has the card. No app to download.

## How it would work

### The guest

1. **Scans the restaurant's QR code**, at the table, at the door or on a flyer.
2. **Signs in once**, with their phone number and a code sent by WhatsApp.
3. **Can save the card** to Apple Wallet or Google Wallet. There it shows the restaurant's brand, the balance and the visits, and it updates by itself.
4. **Earns credits**, by buying or by doing something the restaurant rewards.
5. **Pays tonight's bill with the same card.** Credits go first. The rest is paid by card inside Mesita, with the tip, or straight to the restaurant in cash or on its own terminal.

### The restaurant

It puts a QR code anywhere, with words like "Scan this and get your reward". The guest does the action and earns the credits, up to the limit the restaurant sets. The waiter has nothing to mark.

### Mesita

Mesita gets accounts, saved cards and a pass in the guest's phone. "Powered by Mesita" is the only door from the card to the full app at mesita.ai.

## The reward is always credits

Never a product. No free coffee and no free dessert, not even for visits. The reasons:

- Credits apply by themselves on the next bill.
- The waiter has nothing to check or mark.
- There is one system of rewards, not two.

## What the card offers

Two kinds of products.

**Vouchers: the guest pays first.** A prepayment with a bonus, for example pay $1,000 and get $1,200. The restaurant gets cash up front, and Mesita earns its fee.

**Actions: the guest does something and earns credits.**

| Action | What the guest does |
| --- | --- |
| Loyalty | Comes back; the credits arrive after a number of visits |
| Story | Posts a story about the place ([Mesita Stories](mesita-stories.md)) |

The restaurant sets each action's limit.

## Who wins what

| Who | What they get |
| --- | --- |
| The restaurant | A free loyalty program with its own brand, which also brings prepaid money |
| The guest | Credits, without downloading anything |
| Mesita | Accounts, saved cards and a pass in the guest's phone |

## What exists today

The money half of this idea is live. The card itself is not.

- **Credits at one place**, with a ledger: [Credits](../docs/credits/README.md).
- **Two vouchers at every place**, Small (MX$200, +10%) and Big (MX$2,000, +20%): [Vouchers](../docs/vouchers/README.md). The prices are Mesita's, the same everywhere; a place only switches each one on or off.
- **Paying a bill with credits first** and the rest by card or cash: [Pay bill](../docs/pay-bill/README.md).
- **The guest's page for one place in the app.** Pay opens it: a pink card with the balance and the next bonus, and the place's tickets. Its code is called `loyalty-card-screen.tsx`, in `apps/mobile/shared/src/features/wallet/screens/`. That name is old. It is the credits page inside the Mesita app, not this card.

The old "Loyalty Cards" of November 2026 was something else again: the switch for money back on each bill. It is gone, and the word is banned on screens in favour of Credits ([Banned words](../docs/vocabulary/banned.md)).

## What is missing

- The address `card.mesita.ai` and the branded page.
- Sign-in by WhatsApp code. Today a guest signs in with Apple, Google or a text message ([Sign-in](../docs/sign-in/README.md)), and the guest website has no sign-in at all.
- Buying credits and paying a bill on the web. Both are in the phone app only.
- Passes for Apple Wallet and Google Wallet, and the updates they need.
- Counting visits for a reward, and the actions with their limits.
- The QR codes and where the restaurant sets all this up.

## Why it waits

It is out of the MVP (Pato, 2026-12-17). A card is worth having when the restaurant already sells credit on Mesita, and the first places must get there first. It also needs a second way in, on the web, beside the app guests are being asked to download.

## When to bring it back

When places already sell vouchers and ask for something to hand to their own guests. **Suggestion:** start with the branded page and the vouchers, which reuse live systems, and add the actions after.

## Steps to bring it back

1. Decide what the first version holds (see the questions).
2. Pick a new name for screens, or lift the ban on "Loyalty Cards".
3. Build sign-in on the web, with the same guest account the app uses, so one person never has two balances.
4. Build the branded page, the card and the QR code.
5. Bring voucher buying and bill paying to the web, on the same server functions the app calls.
6. Add the Wallet passes.
7. Add the actions, starting with visits.

## Open questions

- **A balance belongs to one person.** If the guest later downloads Mesita, the card's credits must already be there. That means the same account, matched by phone number.
- **What counts as a visit?** A paid bill is the only proof Mesita has today.
- **How many visits, and how many credits?** Does the restaurant choose, or does Mesita fix it as it does with vouchers? The example of $1,000 for $1,200 is not one of today's two vouchers.
- **Who pays for rewards earned by actions?** The plan says credits at the place, so the place does. They then count against its [credit line](../docs/credit-lines/README.md), like every credit.
- **Does a place need a Commerce account** to hand out cards that only reward visits?
- **What brand material** does the page need, and who uploads it?

## Where the detail lives

[Credits](../docs/credits/README.md) · [Vouchers](../docs/vouchers/README.md) · [Pay bill](../docs/pay-bill/README.md) · [Mesita Stories](mesita-stories.md).
