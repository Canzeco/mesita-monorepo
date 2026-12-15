# Pay bill

Pay Bill is how a guest pays a restaurant bill at the table with Mesita credit. It is waiter-led: the guest opens Pay Bill on the phone and shows a QR; the waiter scans it with a phone the owner paired once, which opens Mesita Service (service.mesita.ai), checks the guest's face and first name, and types the bill and the tip; the guest sees the amount appear live and taps Pay; the waiter taps Receive. The second of those two taps spends the credit and the bill is paid. Credit pays the bill first, never the tip; the rest is paid at the table, or by a saved card through Mesita where the place turned that on. Mesita's fee is 5% of the part paid by card through Mesita, never the tip, taken at the charge as Stripe's application fee once `money_config.collect_fee` is on (off by default, so today no charge carries it); a bill paid with credit or at the table carries none.

The waiter has no account, name or code. The owner pairs each waiter phone once from Business (Waiter phones); on a paired phone the guest's QR is the key (it buys a 3-hour scan token for that place), and the guest's own Pay is the check on every bill. Each bill runs on one 10-minute clock and both screens watch it live; a side that goes silent on its turn ends the checkout after a grace. A bill is one row, `pay_bills`, with its money in `wallet_payments`. Its ticket, the **visit**, is In progress, then Completed when paid or Cancelled with a reason.

Key words: **Pay** (the guest's accept), **Receive** (the waiter's confirm), **version** (each send or edit of the bill; both taps must be on the same one), **tender** (credits, cash or card: how the outside part is paid), **grace** (how long a side may be silent), **checkout on** (a place where Pay Bill is allowed).

## Topics

- [How a bill is paid](pay-is-waiter-led.md)
- [Mesita Service, the waiter's page](mesita-service.md)
- [The waiter's key and cancel](the-waiters-side.md)
- [Live screens and silence](live-screens.md)
- [Paying by card through Mesita](paying-by-card.md)
- [The visit ticket](visit-ticket.md)
- [Visit cancel reasons](visit-cancel-reasons.md)
- [The phone's Pay tab](mobile-pay-tab.md)
