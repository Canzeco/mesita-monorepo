# A guest's own places

Mesita Wallet shows a guest **their own places** and never another one ([its tabs](../mobile-app/wallet-buy-pay.md)). Which places those are is one rule in the database, `guest_own_places` (MESITA-8062), and everything that asks reads it: the list, whether a card can be removed, the remove door, and which notices reach a Mesita Wallet install.

## Which places are a guest's own

A place is theirs for any of these reasons:

| Reason | What it means |
| --- | --- |
| `added` | They added it: scanned its QR, or opened its link in Mesita Wallet. |
| `credits` | They hold credits there, or ever did: bought, received as a gift, or spent. |
| `paid_bill` | They paid a bill there with Mesita. |
| `open_bill` · `purchase_open` · `bid_open` · `reservation_coming` | Something there is still moving. |
| `refund_owed` | The place's Partner account ended and their money is on its way. |

Only a place held by `added` alone can be removed. Any other reason keeps it, and the answer says which. A Rewards card is no reason since MESITA-8189: the places held by one became `added` that day, so no Wallet lost a place.

## The three doors

All three are for a signed-in guest. The phone apps call the first two; no screen calls the third, since a card is never removed from the Wallet.

**`consumer-my-places-list`** answers `{ places: [...] }`, last used first, 200 at most, the ones with credit kept first. Each row has the place's name and photo, its [card's colour](../business-app/card-colour.md) (`card_color`), the credits held (`credits_cents`), what can be spent now, what is on its way, what is owed back, `can_remove`, and which actions are on there: `pay_bill`, `buy`, `gift`, `reserve`. The old visits fields (`visits`, `visits_goal`, `reward_line`, `card_owed`) are always empty; older app builds read them.

A failed read never reads as lost money, and never costs the list for less. The places, the balance or the refunds failing fails the whole answer, since a place missing or a zero where there is credit would be a lie. Any other read only turns a button on or picks a colour: when it fails that button is off, the failure is logged, and the list still answers.

**`consumer-my-place-add`** (body `{ place_id, source: "scan" | "link" }`) adds a **Mesita Partner**: an active place that accepts prepayments now. Whether it does is the same answer its Buy Credits page gives (`vouchersOnSale` in `_shared/wallet/vouchers.ts`): a voucher switched on, Stripe charging, buying not paused and room under its balance limit. It never reads the old cashback setting, which stays off. Everything that can refuse is asked before the one write, and asking again is safe: `outcome` is `added` or `already`. The camera sends `scan`, Add this card `link`. It refuses with 404 `place_not_found`, and 409 `place_has_no_card` (no prepayments now) or `commerce_account_terminated`. A place already the guest's own always answers 200, also when it accepts no prepayments. Once added it stays, whatever the place turns off later, and both apps show its card with no credits: `consumer-wallet-get` counts every added place too.

**`consumer-my-place-remove`** (body `{ place_id }`) takes the added place off. A 409 names what keeps the place: `has_history`, `open_bill`, `purchase_open`, `refund_owed`, `bid_open` or `reservation_coming`.

## Where the code lives

- `supabase/supabase/migrations/20270212005000_guest_own_places_no_visits_card.sql`: the rule and the removal.
- `_shared/my-places/`: `own.ts` reads the rule, `list.ts` builds the rows from the other doors' own rules (balance, Pay Bill, Buy, Reserve), `add.ts` adds.
- `_shared/wallet/loyalty-cards.ts`: the added places as rows, shared with `consumer-wallet-get`.
