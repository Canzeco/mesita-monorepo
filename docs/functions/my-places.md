# A guest's own places

Mesita Wallet shows a guest **their own places** and never another one ([its tabs](../mobile-app/wallet-buy-pay.md)). Which places those are is one rule in the database, `guest_own_places` (MESITA-8062), and everything that asks reads it: the list, whether a card can be removed, the remove door, and which notices reach a Mesita Wallet install.

## Which places are a guest's own

A place is theirs for any of these reasons:

| Reason | What it means |
| --- | --- |
| `added` | They added it: scanned its QR, or opened its link in Mesita Wallet. |
| `visits_card` | They hold its Rewards card. |
| `credits` | They hold credits there, or ever did: bought, received as a gift, or spent. |
| `paid_bill` | They paid a bill there with Mesita. |
| `open_bill` · `purchase_open` · `bid_open` · `reservation_coming` | Something there is still moving. |
| `refund_owed` | The place's Merchant account ended and their money is on its way. |
| `card_owed` | Their Rewards card is full, also after they left it. |

Only a place held by `added` or an unfilled `visits_card` can be removed. Any other reason keeps it, and the answer says which.

## The three doors

All three are for a signed-in guest. The phone apps call the first two; no screen calls the third, since a card is never removed from the Wallet.

**`consumer-my-places-list`** answers `{ places: [...] }`, last used first, 200 at most, the ones with credit kept first. Each row has the place's name and photo, its [card's colour](../business-app/card-colour.md) (`card_color`), the credits held (`credits_cents`), what can be spent now, what is on its way, what is owed back, the visits and the reward, `can_remove`, and which actions are on there: `pay_bill`, `buy`, `gift`, `reserve`. One failed read fails the whole answer: a list with a place missing, or a zero where there is credit, reads as lost money.

**`consumer-my-place-add`** (body `{ place_id, source: "scan" | "link" }`) gives the guest the credits card and the visits card, whichever the place has. Everything that can refuse is asked before the first write, and asking again is safe: `outcome` is `added` or `already`. The camera sends `scan`, Add this card `link`. It refuses with 404 `place_not_found`, and 409 `place_has_no_card`, `commerce_account_terminated` or `profile_needed` (with what is `missing`). A place already the guest's own always answers 200, also with both products off.

**`consumer-my-place-remove`** (body `{ place_id }`) leaves the visits card and drops the credits card's pin in one transaction. A 409 names what keeps the place: `has_history`, `card_owed`, `open_bill`, `purchase_open`, `refund_owed`, `bid_open` or `reservation_coming`. The visits are kept: adding the place again finds the count.

## Where the code lives

- `supabase/supabase/migrations/20270211234500_guest_own_places.sql`: the rule and the removal.
- `_shared/my-places/`: `own.ts` reads the rule, `list.ts` builds the rows from the other doors' own rules (balance, Pay Bill, Buy, Reserve), `add.ts` adds.
- `_shared/rewards/join.ts`: taking a visits card, shared with `consumer-reward-join`.
