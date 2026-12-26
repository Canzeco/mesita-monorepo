# Pay bill

Pay Bill is how a guest pays a restaurant bill at the table with Mesita credit. The guest opens Pay Bill on the phone and shows a QR; the waiter scans it with any phone, which opens Mesita Service (service.mesita.ai), and types the bill and the tip on one page; the guest sees the amount appear live and picks how to pay. A saved card or credits that cover it all end it with the guest's one tap. At the table it takes two, in order: the guest taps I paid, then the waiter taps I received. Credit pays the bill first, never the tip; the rest is paid at the table, or by a saved card through Mesita where the place turned that on. Mesita's fee is 5% of the part paid by card through Mesita, never the tip, taken at the charge as Stripe's application fee once `money_config.collect_fee` is on (off by default, so today no charge carries it); a bill paid with credit or at the table carries none.

The waiter has no account, name or code, and no phone is paired: anyone who scans the guest's QR can send the bill and take the payment. The QR is the key (it buys a 3-hour scan token for that place), and the guest's own answer is the check on every bill. Each bill runs on one 10-minute clock and both screens watch it live; a waiter who goes silent before sending, or a guest who goes silent while choosing, ends the checkout after a grace. A bill is one row, `pay_bills`, with its money in `wallet_payments`. Its ticket, the **visit**, is In progress, then Completed when paid or Cancelled with a reason. A paid bill also counts the day's visit on the guest's [Rewards](../rewards/README.md) card at that place (One QR, MESITA-8039), after the answer and never in the payment's way.

Key words: **Pay** (the guest's accept; at the table its button is I paid), **Receive** (the waiter's I received), **Not yet** (the waiter's other answer: the money has not come, so the bill goes back to the guest), **version** (each send, edit or return of the bill; every tap names the one on screen), **tender** (credits, cash or card: how the outside part is paid), **grace** (how long a side may be silent), **checkout on** (a place where Pay Bill is allowed).

## Topics

- [How a bill is paid](pay-is-waiter-led.md)
- [Mesita Service, the waiter's page](mesita-service.md)
- [The waiter's key and cancel](the-waiters-side.md)
- [Live screens and silence](live-screens.md)
- [Paying by card through Mesita](paying-by-card.md)
- [The visit ticket](visit-ticket.md)
- [Visit cancel reasons](visit-cancel-reasons.md)
- [The phone's Pay tab](mobile-pay-tab.md)
- [Pay Bill on the web, at one place](../rewards/pay-page.md), built and switched off

## Hidden by Capabilities

Admin › Capabilities › Payments off hides Pay Bill ([Capabilities](../admins/capabilities.md), MESITA-7700): the phone has no Pay tab, `consumer-pay-code-get` gives no new code, and the Service page says payments are off, because `service-sign-in` by a scanned code and `service-bill-open` answer 404 `not_available`. A bill already open stays on the guest's phone to its end: it still reads, sends, takes a card and closes, and cash already received is still recorded.
