# Quick Checkout

> Part of [Vouchers](README.md). A visitor with no account buys a voucher on mesita.ai, and takes the credit afterwards.

**State: the server is built and switched off (MESITA-8110). The pages on mesita.ai are not built yet.** Nothing is sold this way today.

## The flow

1. A visitor opens a place's buy page and taps one voucher. There is no sign-in.
2. They pay by card on Stripe's own page (Checkout), on the place's Stripe account. Stripe asks for their email.
3. They come back to a page that says "Your credit is ready. Take it.", with the voucher's link, `mesita.ai/v/<key>`. An email brings the same link.
4. They sign in with Google or a phone number and take the credit. Any account works: it does not have to match the email.
5. The credit is then ordinary credit of that person at that place. What was paid is spendable at once. The bonus lands 3 hours after the **payment**, not after it was taken.

Small (MX$200) and Medium (MX$500) only, one voucher per payment, by card only, with a bank check (3-D Secure) whenever the bank can do one. No promotion codes and no saved card.

## The purchase has no owner until it is taken

It is an ordinary `wallet_purchases` row with `paid_by = 'quick_checkout'`, `channel = 'web'`, an empty `consumer_id`, and where the visitor came from in `source` (`google`, `instagram`, `qr`, or null). Its entries on [the ledger](../credits/the-ledger.md) are written when it is paid, with no owner, so the place owes the credit from that moment and it counts in its [capacity](../credit-lines/capacity.md).

**Not taken yet** means `paid_by = 'quick_checkout'` and `claimed_at` is null. Those are the words the place's Prepayments list and Admin's voucher list show where the guest would be; "Deleted guest" stays for a closed account. Never test for an empty `consumer_id`: someone who took a voucher and later closed their account leaves it empty too, and that voucher can never be taken again.

`voucher_links` holds one row per purchase: the key (as a hash, and sealed so the link can be shown and emailed again), the paying browser's own secret (as a hash), the payer's email and the state of the email. The purchase and its link are written together, before Stripe is asked for anything, so a payment can never exist without a way to take it.

## Who can take it

The first signed-in person who opens the link and taps, once and for good. `wallet_voucher_claim` gives that person the purchase and its entries in one transaction, with their times unchanged. A person who already took it is told so again; anyone else reads that it was taken.

- **Opening the link takes nothing**, and it never says who paid.
- **The key is a secret.** 32 random bytes; it is never sent to Stripe and never logged. Forwarding the email gives the credit to whoever opens it first, and the email says so.
- **The return page needs two secrets**: the Stripe session's id and the secret the browser made before paying. The place can see the session's id, so it is not enough alone.
- **Wrong email?** The browser that paid can send the link to another address, or again to the same one, three times. Each time the key changes and the older link stops working. When the credit is taken the email and the sealed key are erased.

What the page reads (`voucher_link_state`):

| State | Meaning |
| --- | --- |
| `waiting` | Not seen as paid yet |
| `expired` | Not paid; nothing was charged |
| `ready` | Paid, and nobody took it |
| `taken` | Someone took it |
| `refunded` | The money went back; nothing to take |
| `disputed` | The bank opened a dispute; it cannot be taken now |
| `checking` | Mesita is checking the payment |

## One settle step

`settleQuick` (`_shared/wallet/quick-settle.ts`) is the only code that makes such a purchase paid. The Connect webhook, the settle cron, the return page and the claim all call it. It reads the purchase's own session from Stripe, on the place's account, and compares the purchase, the amount, the currency and the mode. Then `wallet_quick_settle` writes everything at once: the credit, any refund or dispute already known, and the email in its queue. An event that is not this purchase's is ignored; a session that is this purchase's and does not match goes to [Money issues](../disputes-and-refunds/money-issues.md).

When Stripe cannot be read for 4 hours, as when the place cuts Mesita off from its Stripe account, the purchase goes to Money issues like any other. The cron looks again at unpaid ones under review for 7 days, so a payment found late is still credited. One that ended unpaid is not read again: Stripe had said its page expired, and an expired page takes no payment.

A dispute's state is read before the purchase is locked, so an older read never reopens a dispute already over; a dispute opened later does block again.

## Refunds and disputes

Mesita makes no refund here either: the place refunds in its own Stripe dashboard.

- **Before it is taken**, a refund cancels the credit, bonus included, and there is nothing to take. A partial one leaves the same share of the price and of the bonus. An open dispute blocks the claim; one the place wins opens it again.
- **At the claim**, Stripe is read first, so a refund Mesita has not heard of is applied before anyone can hold the credit. If Stripe does not answer, nothing is taken and the person tries again. If the place cut Mesita off from its Stripe account, a purchase already paid is given from the ledger and staff get a finding.
- **After it is taken**, it is that person's purchase, and [Refunds](../disputes-and-refunds/refunds.md) and [Disputes](../disputes-and-refunds/disputes.md) work as for any other.
- **When the place's Merchant account ends** before it is taken, whoever takes it gets a [Refund](../tickets/refund.md) in money, not credit ([Terminate a Merchant account](../credit-lines/terminate-a-commerce-account.md)).

Credit nobody takes never expires.

## Limits

- 10 starts an hour from one address, and 10 vouchers taken a day by one account ([Limits](../admins/limits.md)).
- At one place: 6 unpaid purchases from one address (guests on a restaurant's Wi-Fi share one), 10 in all, and at most a quarter of the room the place has left held by them. The first one always passes the quarter.
- Stripe's page closes 31 minutes after the purchase opens; the place's room is held for 35 plus the usual 20.
- A browser that starts a second purchase closes the page of its first.
- The guest's own limit (10 Big vouchers at a place) and the daily purchase limit do not apply: there is no guest yet.

## The doors

| Function | Who calls it | What it does |
| --- | --- | --- |
| `consumer-voucher-quick-start` | Anyone | Opens the purchase and answers Stripe's page |
| `consumer-voucher-quick-get` | The browser that paid | The return page: the state, and the link once it is ready |
| `consumer-voucher-quick-email-set` | The browser that paid | Sends the link to another address |
| `consumer-voucher-link-get` | Anyone with the key | Shows the voucher |
| `consumer-voucher-link-claim` | Signed in, with the key | Takes the credit |

Each one's body, answers and codes are in the header of its `index.ts`. `consumer-vouchers-list` answers `quick_checkout: true` where it is open, and only there may the web show it.

## Switching it on

All of these must hold; the first two move by a migration and are Pato's:

1. the flag `quick_checkout` ([Feature flags](../operations/feature-flags.md));
2. the place's id in `app_config.web_places`. The list is **shared** with [Buy Credits on the web](buy-on-the-web.md) and [Pay Bill on the web](../rewards/pay-page.md): a listed place is listed for every one of the three flags that is on;
3. the email sender's two secrets, `EMAIL_API_KEY` and `EMAIL_FROM`. Without them no purchase starts, because the link could not be sent. The email says "reply to this email", so the sender must be a mailbox someone reads;
4. the Payments capability, and everything a sale in the app needs: the place's switches, its Stripe account and room under its limit.

The Connect webhook should hear `checkout.session.completed` and `checkout.session.expired`; without them the cron settles up to 5 minutes later.

Know before switching it on:

- **The place can see the payer's email in its own Stripe dashboard.** Stripe's page on the place's account always does this. Mesita itself never gives it to the place.
- **If the service key changes, links already sent keep working.** Only the sealed copy is lost: the return page cannot show the link again, and an email not sent yet cannot go out. The browser that paid can ask for a new link; a buyer who never got the email and lost that page needs staff, and there is no staff tool for it.
- A purchase being paid holds up ending the place's Merchant account, about half an hour as a rule: the end reads Stripe first and settles what it can. One that Stripe will not let Mesita read holds it for as long as that lasts, and after 4 hours it is on Money issues for staff, as any voucher is.
- A refunded purchase nobody took keeps the payer's email. No clean-up is built.

Turning the flag off, or taking the place out of the list, stops new purchases. One already open is paid, settled, emailed and taken as before.

Pinned by `_shared/wallet/quick-start.test.ts`, `quick-settle.test.ts`, `quick-link.test.ts` and `voucher-link.test.ts`, and by `tests/database/quick_checkout.test.sql` and `quick_checkout_concurrent.test.sql`.
