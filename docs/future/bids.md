# Bid Credits

**State: built, switched off.** The switches are the server's `bids` flag and `bids` in the phone app's `app-features.ts`.

## What it is

**A guest names the money, and places compete for it.** The guest sends one offer to several places. The first to accept gets the guest's payment, and the guest gets credit at that place with a bonus bigger than any voucher's.

## How it works

### The guest

1. In Buy Credits at a place, picks Bid, then a size: a Small Bid of MX$200 at +30%, or a Big Bid of MX$2,000 at +40%. At places in dollars they are US$10 and US$100.
2. Picks 2 to 20 places and a saved card, and sends it. Nothing is charged.
3. Waits up to 10 minutes, and can cancel while no place is accepting.
4. When a place accepts, the card is charged. The price is credit at once, and the bonus lands 3 hours later.
5. When nobody accepts, the bid ends and nothing is charged.

### The place

The team gets a push. The live bid shows who asks, what they pay, and what the place would owe in food. The owner or an editor presses Accept or Not now. An accepted bid uses room in the balance limit, like a voucher.

## What exists today

All of it, hidden. Production had no bid when it was switched off.

- **The flag:** `feature_flags.bids`, set to false by `20270212012000_bids_off_mvp.sql` (MESITA-8235). While it is off nobody can send, accept or decline a bid, and a place gets no bid push.
- **The phone:** `bids: false` for Mesita in `apps/mobile/shared/src/lib/app-features.ts`. The Bid choice, Send a bid and How it works cannot be reached, and their old links open Buy Credits.
- **Business on the web:** it follows the flag. There is no Bid Credits row in Prepaid Vouchers, and no live bids or count in Activity.
- **What never stops:** the guest's Cancel, the cron that ends bids, the cron that settles them, and everything about money already won: the credit, its bonus, refunds and disputes.
- **Past bids:** a guest who has any still sees them in Tickets, a place in Activity › Vouchers, and Mesita staff in Admin › Activity › Bids.
- **Kept as they were:** the Edge Functions, the tables, `bid_config`, and each place's own Bids setting, which is on by default.

The mechanics are in [Bids](../bids/README.md). The drawing is [Diagrams › Bid](../diagrams/bid.md).

## What is missing

Nothing in the code stops it from being switched on. Two things decide whether it works for a guest:

- **Places that answer in 10 minutes.** A place learns of a bid only by push, and no phone has been seen to receive one. The [Mesita Business phone app](business-phone-app.md) is paused, so the push goes to the owner's Mesita app.
- **Enough places near the guest.** With few, most bids end with no answer.

## Why it waits

It is out of the MVP (Pato, 2027-01-02). Vouchers already let a guest prepay, and a bid needs many places in one area that watch their phones.

## When to bring it back

When a city has enough places that sell credits and answer quickly. **Suggestion:** start with one city. The flag has no city setting, so every place elsewhere needs its own Bids setting turned off first.

## Steps to bring it back

1. Send a bid push to a real place's phone, and see it arrive.
2. Write a migration that sets `feature_flags.bids` to true, as `20270209090000_bids_live.sql` did. Business follows it at once.
3. Set `bids` to true for Mesita in `app-features.ts`. The phone needs a new build. **Builds already installed from before MESITA-8235 show Bid as soon as the flag is on.**
4. On mesita.ai, take "Mesita Bids is not available yet" out of the thesis page, in both languages.
5. Put bids back in the Business sentences that lost them in MESITA-8235: the new owner, guarantor, Terminate and editor lines.
6. Name Bid Credits in the MVP line of `rules/README.md` again. That is Pato's change.
7. Remove the "Not in the MVP" notes in its Docs, and delete this file and its row.

## Open questions

- Does it open in one city first, or everywhere at once?
- Should it wait for the Mesita Business phone app?
- Is it for every guest, or part of [Mesita One](mesita-one.md)?

## Where the detail lives

[Bids](../bids/README.md) · [Switched off, and how to bring them back](../bids/launching-bids.md) · [The bid lifecycle](../bids/lifecycle.md) · [Accepting a bid](../bids/accepting.md) · [On the phone](../bids/mobile-app.md) · [On the Business side](../bids/business-app.md) · [Feature flags](../operations/feature-flags.md)
