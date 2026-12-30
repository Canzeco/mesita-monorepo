# Money

The money words. In one sentence: a guest prepays a place and holds **credits** there; the place owes those credits as food and drinks, within its **Prepaid capacity**; the guest spends them on a **bill** at the table. The ledger and its rules are in [Credits](../credits/README.md); each way to get or spend credit has its own folder, linked below.

## What the guest holds

- **Credits** — what a guest holds at one place: the place's debt to that guest, in that place's currency. They spend only there, never expire, and can be sent to another guest. One pool per place. "Credits" is the guest's word; "Prepaid capacity" is the place's.
- **Available · Pending** — a guest's balance at a place: what can be spent now, and the bonus still on its way.
- **Wallet** — code's word for the guest's credits, one row per place (`consumer-wallet-get`, `/wallet/place/<id>`). Each is a card on the phone's **Wallet** tab.
- **Card** — the place's card in the guest's phone app (`/wallet/place/<id>`): the guest's credits there, the bonuses still to land and the place's tickets. Pay holds them all in one stack. It shows no stamps (MESITA-8099). **Stamps** is the word for the visits counted on a [Rewards](../rewards/README.md) card; in Spanish, sellos.
- **bonus** — the credit added on top of what the guest paid, in percent. Only a prepayment earns one: it lands 3 hours after a voucher is paid or a bid is accepted, and reads Pending until then. Paying a bill earns none.

## Getting credits

- **Voucher** — one product a guest buys ahead: pay a price, get that much credit now and the bonus 3 hours later. Three are on sale, the same at every place: **Small** (MX\$200, +5%), **Medium** (MX\$500, +10%) and **Big** (MX\$2,000, +20%), up to five of each in one purchase. Stored keys keep older amounts: `voucher_200` is Small, `voucher_1000` is Medium, `voucher_5000` is Big. No voucher is off sale (`OFF_SALE_VOUCHERS` is empty). Prices live in `cashback_defaults`, set on Admin › Pricing ([Catalog and prices](../vouchers/catalog-and-prices.md)). [Vouchers](../vouchers/README.md).
- **Buy Credits** — buying a voucher: the phone's **Buy** tab, a button on the place screen, and the button on a place's Offers page. Code keys stay `prepay`.
- **Offers** — a place's page where the guest buys its vouchers. A place that cannot sell reads "Not available" on Buy Credits. The owner switches each voucher on Mesita Business's **Payments** page.
- **Bid Credits** — a guest offers to prepay a **Small Bid** of MX\$200 or a **Big Bid** of MX\$2,000 (in dollars, US\$10 or US\$100; `BID_AMOUNTS_BY_CURRENCY`) at two or more places, which have 10 minutes to answer **Not now** or **Accept**; the first place to Accept is paid, and the guest gets that credit plus a fixed bonus, +30% on a Small Bid and +40% on a Big Bid. Behind the `bids` flag. [Bids](../bids/README.md).
- **Gift** — part of a guest's credit at one place, sent as a one-time link (**Send Gift**; `consumer-gift-send`, `consumer-gift-claim`, `consumer-gift-take-back`). The first signed-in guest who opens it takes it; the sender can take it back until then. A gift changes who holds the credit, never what the place owes. [Gifts](../gifts/README.md).

## Spending credits

- **Pay Bill** — paying a bill at the table, led by the waiter. The phone's **Pay** tab, and a row of the owner's Payments › Sell that is **Always on**, with no switch (MESITA-7661; `place_settings.cash_payments` is the server's). Credit pays first, never the tip; the rest is paid at the place in cash or on its own terminal. No card pays a bill through Mesita. [Pay bill](../pay-bill/README.md).
- **Pay Bill offer** — one optional box on the guest's bill, before Pay: it offers the smallest voucher on sale whose price covers what is left to pay (the bill before tip, minus spendable credit), only when that price is at most twice the remainder (`_shared/bills/bill-offer.ts`). It reads "Buy credits for {{price}} here and pay this bill with it". The admin console's **Pay Bill offer** card shows how it does.
- **checkout** — one Pay Bill run, in limits and copy. A place where Pay Bill does not work is not listed there and shows no Pay Bill button. How many checkouts a guest or a place may open an hour is a live setting.

## The place's side

- **Payments** — the module and its page in Mesita Business (it read Commerce from 2026-12-15 to 2026-12-22, MESITA-7711; the address says `payments`, and the code and the catalog keys still say `commerce` in places). Never the **Partner account**, which keeps its name: the place's own Stripe Connect account, the Partner account and its capacity, and the offers. The place is the merchant of record. [Stripe Connect](../stripe-connect/README.md).
- **Onboard** — the steps Payments shows until the place can sell: sign the Partner agreement, connect Stripe, request capacity (Prepaid capacity, and Mesita Capital if they want it; Mesita approves each). It has no page of its own (`/onboard` leads to Payments).
- **Mesita Partner** — a place that accepts prepayments (Pato, 2026-12-30, MESITA-8151). Not [Premier](discovery.md), which a place buys to be shown higher: a place can be either, both or neither. What a Partner signs is the **Partner agreement**.
- **Partner account** — (Merchant account until 2026-12-30, MESITA-8171, and still in Mesita Business and the guest apps until their own issue; the code, the tables and the Docs' file names still say `commerce`) what lets a place sell credit: an owner signs the **Partner agreement**, the place's contract with Mesita, once, before connecting Stripe. It holds the capacity and the credit guests hold. Its states, in the admin console: **Setting up · Selling · Paused · Payment due · In collection · Payment clearing · Settled**; a place that is Setting up accepts no prepayments yet, so it is not called a Mesita Partner. A place has one open at a time and keeps the ended ones. Code keeps `loyalty_cards_contracts` and `business-loyalty-cards-contract-sign`. [Partner accounts](../credit-lines/commerce-accounts.md).
- **Prepaid capacity** — "How much credit your guests can hold at once." The owner's and Admin's name since 2026-12-23 (MESITA-7752; "Capacity" for a day, "balance limit" before, still the word in the Partner agreement's text, the code and older docs): the most prepaid balance (face value) a place's guests can hold there at one moment; it frees up as they spend. The owner requests US\$1,000 or US\$10,000, later up to US\$100,000, and Mesita approves it on Admin › **Approvals**. It only grows while the Partner account is open. States **Waiting · Approved · Live · Rejected · Withdrawn · Ended**. Never "credit", "credit line" or "prepayment limit" to a place; code keeps `credit_line`. [Balance limit](../credit-lines/README.md).
- **Growth capacity** — the most Mesita Capital a place may have open, in what an owner and Admin read (MESITA-8056; it read Mesita Capital before). With **Prepaid capacity** it is one of a place's two capacities. Advance capacity left the plan with its weekly line (2026-12-27, MESITA-8084).
- **Mesita Capital** — "How much Mesita can pay you ahead." Mesita pays a place today for food and drinks it serves later (Pato, 2026-12-23, MESITA-7764). The same words name the amount: the most of it a place may have open at once, asked for and approved apart ("Forward capacity" until MESITA-7764, "Special capacity" before; code keeps `kind: "special"`). Off today. "Capacity" alone means both. [Two capacities](../credit-lines/README.md#two-capacities).
- **Mesita Capital purchase** — one payment of it ("Forward Sales" until MESITA-7764, "Menu Advance" before). Mesita is the buyer, so it is "the purchase", never "your purchase". Admin's records call one an advance (`special_advances`). Each has one **payee**, the place's own Stripe account when it was recorded. Never a loan, and never "lend", "interest" or "repay". A guest reads **Special** on the vouchers it sells. In Spanish these names stay in English. `thesis/` still prints Forward Sales. [Special vouchers](../vouchers/special.md).
- **face value · outstanding · limit · available** — face value is price plus bonus; outstanding is what the place owes plus purchases still being paid; the **limit** is the sum of its live lines; available is limit minus outstanding. Credit sold draws on the oldest line first; credit spent repays the oldest line first.
- **Activity** — Mesita Business's record of the place (code and function names say monitor) ([Apps and tabs](apps-and-tabs.md)). **Customers** is who came, how often and what they spent; it fills from Pay Bill.
- **Mesita's fee** — 5% of a voucher's price and of what the guest pays on an accepted bid, nothing on a bill; taken at the charge, never billed later. There is no fee invoice. [Pricing](../pricing/README.md).
- **Vouchers Off · Pay Bill Off** — Mesita's overrides, set per place with a note. They sit above the owner's voucher switches and the always-on Pay Bill, and never write them.
- **closed** — a place Mesita hid, with both overrides on, until Mesita reopens it; a statement lists what it owes, guest by guest. [Closure](../closure/README.md).

## Trouble

- **refund** — Mesita makes none, and credits are not refundable. A place can refund a charge in its own Stripe dashboard; the ticket then reads Refunded and the unspent credit is taken back. [Disputes and refunds](../disputes-and-refunds/README.md).
- **dispute** — a purchase with an open card dispute reads **Disputed** and holds the guest's credit there.
- **Money issues** — the admin page where a failed transaction is fixed.

## Words with two meanings

- **discount** — (1) the referral discount: whoever pays Mesita with a partner code pays 20% less; (2) **Discount Credits**, the guest solution: credit bought below its face value. The bill itself is never discounted: "there are no discounts off the bill".
- **Cashback** — gone for good (Pato, 2026-12-27: "there are no cashbacks anymore"). No bill earns credit back, and no screen, export or Business page says the word: a guest earns a bonus only by prepaying, and it lands later. Leftover names keep the word (`cashback_cents`, `cashback_bps`, `cashback_defaults`, `loyalty_cards`).
