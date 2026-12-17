# Sending credit

How a gift moves: the sender sends, a friend takes it or the sender takes it back, and what each step refuses. Three Edge Functions do it, each calling one database function under the guest's `wallet_lock`; the ledger records each move as an entry (`gift_out`, `gift_in`, `gift_back`) on `wallet_gifts`. Shared code: `_shared/wallet/gift.ts`, `gift-send.ts`, `gift-claim.ts`.

## Send

On the phone the guest opens a place's Loyalty Card and taps Send Gift (`features/wallet/screens/send-gift-screen.tsx`). If they already have open links there, Send Gift first lists them, to copy one again or make a new one. The guest types an amount; `consumer-gift-send` (`{ place_id, amount_cents, request_id }`) calls `wallet_send_credit`, which:

- takes the amount off the sender's balance at once (`gift_out`, Available now) and writes an `open` row in `wallet_gifts`;
- answers a 6-character key, from which the phone builds the link `mesita.ai/g/<key>` to share ([Gift links](gift-links.md)).

A replay of the same `request_id` answers `already_sent` with no key. Refusals:

| Code | When |
| --- | --- |
| 400 `amount_required` | No whole amount above zero. |
| 400 `above_cap` | More than one link can carry (`MAX_PAYMENT_INPUT_CENTS`, MX$100,000: a typo guard, never a product limit). |
| 409 `not_live` | Live mode with `money_config.sending_live` off, as it is until the lawyer answers (MESITA-7278). Test mode always sends. |
| 404 `place_gone` | The place is not there any more. |
| 409 `insufficient` | More than the giftable amount; the answer's `spendable_cents` is what can be sent. |
| 409 `commerce_account_terminated` | The place's Commerce account ended: the guest's credit there is locked and cannot be sent ([Terminate a Commerce account](../credit-lines/terminate-a-commerce-account.md)). |
| 409 `too_many_open` | The sender already has 10 open links at this place (`GIFT_MAX_OPEN`); the answer carries `max_open`. |

**What is giftable.** All of it, at once (Pato, 2026-12-17, MESITA-7218): under `wallet_lock`, the most a guest can send at a place is their spendable credit there, bonus included, however recently it was bought. The balance is read under the lock, so two racing sends cannot both pass. The phone's refusals name the server's numbers, for example "You have {{max}} links waiting here. Take one back first."

There was a wait until then, and the rule is still in `wallet_send_credit`, set to nothing: `money_config.gift_dispute_window_days` is 0 (migration `20270205130000_gifts_immediate.sql`; unset it means 90). With a number of days, the face value still standing of the sender's own purchases there paid inside them is taken off what can be sent. **What no wait costs:** credit bought with a stolen card can be sent and spent before the bank takes the money back, so the contracts must say who covers that loss ([Credits › For the lawyer](../credits/for-the-lawyer.md)).

## Take

A friend opens the link. Signed out, the phone and the web show a read-only preview ([Gift links](gift-links.md)). Signed in, the app's gift screen (`app/pay/gift/[token].tsx`) first looks, then takes:

- **Look** (`consumer-gift-claim` with `look: true`): how much, at which place, whether it is still open, whether it is the caller's own link (`mine`) or already theirs (`yours`).
- **Take** (`consumer-gift-claim`): `wallet_claim_gift` writes `gift_in` for the friend, Available at once at that place only, and marks the gift `claimed`. A gift is taken once, never by its sender, never across test and live mode.

Refusals: 404 `gone` ("That link isn't here.", also for a gift of a place's [Commerce account](../credit-lines/commerce-accounts.md) that is no longer open: when an account ends, every open link goes back to its sender, [Terminate a Commerce account](../credit-lines/terminate-a-commerce-account.md)), 409 `claimed` ("Someone already took this credit."), 409 `taken_back` ("Your friend took this credit back."), 409 `own_gift` ("This is your own link. Send it to a friend."), 409 `guest_cap` (the gift would put the friend past the most one guest holds at a place, 10 Big vouchers of credit: [Credits › The order and the fee](../credits/the-order-and-the-fee.md); the gift stays open, and the friend can take it after spending some credit there), 429 `too_many_tries` (wrong keys, [Gift links](gift-links.md)).

## Take back

While nobody has taken it, the sender can take a link back from Me › Tickets or the Loyalty Card: `consumer-gift-take-back` (`{ gift_id }`) calls `wallet_take_back_gift`, which returns the credit to the sender at the same place, Available at once (`gift_back`), and marks the gift `taken_back`. The link then gives nothing. If a refund or a lost dispute of the sender's purchases at that place could not take back all it should (it found the credit sitting in an open link, so it booked the rest **uncovered**), the returning credit pays that first: under the same lock, a `reversal` (reason `gift_back`) on each such purchase, oldest first, up to the link's amount, moves the cents from uncovered to reversed, and a purchase left with nothing uncovered leaves `needs_review` for `refunded` or `partly_refunded`. The answer names it as `recovered_cents`. So buying credit, sending it to a link you keep, charging the card back and taking the link back never leaves you with both the money and the credit. Refusals: 404 `gone` (not the caller's), 409 `claimed` ("Your friend already took it").

The sender can also see an open link again: `consumer-gift-link-get` opens the key kept sealed on the row, only for the sender, only while the gift is open and only in the current payments mode.

## What the place sees

The place's Business app has a Gifts page for gifts at the place (`apps/mobile/business/src/app/business/place/[placeId]/gifts.tsx`); a claim or a take-back moves it live (`tellPlace`). The gift's amount never changes the place's outstanding: it moves between two guests' balances. [Business app › Monitor](../business-app/monitor.md).

## Limits

- A gift lives at one place; it cannot move credit between places.
- Gifts never expire: an open link stays open until it is taken or taken back.
- There is no gift code to type: a gift is a link only.
