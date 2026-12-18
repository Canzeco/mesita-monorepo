# Words and balances

The words every money screen and function uses, on the place's side and on the guest's, and how amounts and currencies are stored. If a screen says "credit", it means one of the quantities below.

## The place's side

A guest's credit at a place is the place's debt to that guest. It sits in the place's [Commerce account](../credit-lines/commerce-accounts.md), and every number on this page counts the open one only. Four numbers describe how much a place may still sell:

- **Face value** is what a voucher puts on the guest's balance: price plus bonus. A MX$2,000 voucher with a +20% bonus has a face value of MX$2,400. The limit counts face value, because the bonus is food the place owes too.
- **Outstanding** is what counts against the limit: the credit the place owes its guests now (open gift links included), plus purchases still being paid while their hold lasts. One function answers it, `wallet_place_outstanding`. A purchase still being paid counts for capacity but is not owed: the amount a closing place owes leaves it out.
- **Limit** is the place's [balance limit](../credit-lines/README.md): the sum of its live rows (`place_credit_limit`, `place_credit_limit_info`). A place with no live limit has a limit of 0 and sells nothing.
- **Available** is limit minus outstanding, never below zero and never above the limit. The guest's Offers page shows it as one line naming the place ("Taquería Orinoco has MX$12,000 left to sell"), so it is never read as the guest's own credit.

How the hold, the lines and the oldest-line-first rule work is [Balance limit › Capacity](../credit-lines/capacity.md). "Balance limit" is the place's word; "credits" is the guest's.

## The guest's side

A guest's balance at one place has four parts, answered by `wallet_balances` (all places) and `wallet_balance` (one place):

- **Available**: credit that can be spent now. What the guest paid for a voucher is Available at once.
- **Pending**: credit not landed yet, today only a voucher's or a bid's bonus during its wait. The read also answers `next_ready_at`, when the next Pending amount turns Available.
- **Held**: credit that a bill accepted for payment, or an open card dispute, is holding. It is still the guest's but cannot be spent twice.
- **Spendable**: Available less held. This is the number a bill, a gift or the Pay tab can use.

Credit lives at one place only. It never expires, is never cash and cannot be withdrawn. The place's selling switches never stop a guest spending credit already held; only Pay Bill switched off (by the owner or by Mesita) stops spending, because no bill can be opened there.

## Money and currencies

- **Every amount is whole hundredths** (centavos) in the ledger, even for a currency with no cents: ¥1,000 is stored as 100000, so every screen formats the same way. Stripe wants a zero-decimal currency in whole units, so the amount is converted only at the Stripe boundary (`toStripeAmount`, `fromStripeAmount` in `_shared/wallet/money.ts`).
- **One money format.** Every screen formats amounts with `moneyLabel` (`_shared/core/money-label.ts`, copied to the apps), and every amount names its currency (MX$, US$, CA$).
- **Currency codes are lower case on every money table**, as Stripe sends them (`mxn`), under one CHECK `^[a-z]{3}$`: the wallet tables, bills, commissions, credit lines, the signed Commerce accounts and the limit defaults. Only `places.currency` is ISO upper case (`MXN`); it is the place's own attribute, set from its country, and money functions read it through `lower()`. `wallet_place_outstanding` takes the stored case and refuses any other with SQL error 22023 rather than answer 0. Edge Functions answer screens in upper case where they always did.
- **A place sells in its own currency.** Vouchers sell in MXN, USD and CAD only (`VOUCHER_CURRENCY_LIST` in `money.ts`); a place in another currency sells none, and a Stripe account that does not settle in the place's currency is refused (`currency_mismatch`).
- **Clients never compute money.** Prices, bonuses, fees and sums come from an Edge Function; screens print them.
