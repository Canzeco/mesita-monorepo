# No card pays a bill

Mesita never charges a card for a bill (Pato, 2026-12-27, MESITA-8096: "vamos a quitar los pagos de terminal completamente", "entonces es puro prepago"). A guest's credits pay the bill; what they do not cover, and the tip, is paid outside Mesita, in cash or on the place's own terminal. A card in Mesita only buys credits before the bill: a [voucher](../vouchers/README.md) or a won [bid](../bids/README.md). Paying by card from the phone was built (MESITA-6653), was on at no place and never charged a bill, and was removed whole.

## How the server holds it

- `readBillAnswer` (`_shared/bills/pay-bill-input.ts`) reads the guest's answer. `tender: "card"`, or `other_way` from an older phone, is refused 409 `card_off` ("This place takes the bill at the table. Pay there.") before anything runs. No code creates a PaymentIntent for a bill.
- `pay_bill_accept_card` refuses every call with `card_off` (`20270212000300_no_card_pays_a_bill.sql`). It and `pay_bill_card_failed` have no caller and are dropped in a later migration. `pay_bill_accept` is the only way a bill is accepted.
- `place_settings.pay_cards` reads false everywhere, decides nothing, and Business cannot set it (400 `unknown_switch`). The column, `card_cents` and `tender` card stay for the reads that list them.
- The guest's poll answers `card_pay: false`, so an older phone draws no card.

Tests: `_shared/bills/pay-bill-input.test.ts` and pgTAP `pay_bill_no_card.test.sql`.

## When credits cover the whole bill

A restaurant's terminal cannot close a sale at zero. Business › Activity › Bills tells the place what to do: enter the credits as a discount on the terminal and leave MX$1 to charge outside Mesita. It is a note for the place; the guest and the waiter's page never show it, and Mesita adds no peso to the bill.

## Buying credits during the bill

The guest may still buy a voucher from the open bill ([Prepay inside Pay Bill](pay-is-waiter-led.md#prepay-inside-pay-bill)). That is a purchase of credits, with a voucher's fee and rules, and the bill is then paid with credits.
