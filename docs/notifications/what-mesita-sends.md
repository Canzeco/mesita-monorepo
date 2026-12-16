# What Mesita sends

Every notice Mesita sends, who gets it, what triggers it, which code writes it, and which switch decides its push. A notice is a Me › Notifications row (`consumer_notifications.kind`) plus, usually, a push; a few are a push alone, an email, or a phone call.

## Rows and pushes

The push's title is the place's name ("Mesita" when there is none) and its body is the sentence from `_shared/notifications/push-text.ts` in the reader's language. The list on the phone draws its own sentence from the row's kind and payload, in the app's language ([Me › Notifications](me-notifications.md)).

| Kind | To | Trigger and writer | Push switch · body |
| --- | --- | --- | --- |
| `reservation` (outcome `made`) | Guest | A new reservation is accepted (`reservation-book.ts`); a replay writes nothing | `reservation_made` · "Is being asked for your table." |
| `reservation` (`confirmed`, `declined`, `unreachable`, `unresolved`, `place_cancelled`) | Guest | The booking ends: the place confirmed or said no, nobody who books was reached, it ended with no table for another reason, or the place cancelled on the phone. Written by the reservation engine (`_shared/reservations/reservation-notification.ts`) | `reservation_finished` · "Confirmed your table.", "Couldn't take your table.", "Didn't answer when Mesita called.", "No table was booked. Open it to see why.", "Cancelled your table." |
| `reservation` (`counter_offer`, `change_proposed`) | Guest | The place offered other times, or asked to change a confirmed table ([Place calls in](../voice-agent/place-calls-in.md)) | `reservation_needs_answer` · "Offered another time.", "Asked to change your table." |
| `credit_arrived` | Guest | A voucher purchase was credited. SQL writes it in the credit's own transaction (`wallet_credit_purchase` → `wallet_notify_purchase_credited`), once per purchase (`_shared/wallet/credit-push.ts`) | `voucher_principal_credited` · "{amount} in credits arrived." or "… Bonus of {bonus} in {wait}.", the wait read from the row's `bonus_wait_minutes`. A won bid's row also names `bid_id`: switch `bid_guest` · "Accepted your bid. {amount} in credits now, {bonus} bonus in {wait}." |
| `credit_ready` | Guest | A pending bonus turned available; the settle cron writes the rows (`wallet_notify_ready_credit_rows`) and pushes each | `bonus_credited` · "Your bonus of {amount} in credits arrived." |
| `bill_paid` | Guest | A bill was paid. `pay_bill_pay`, the one door that sets a bill paid, writes it once per bill (`_shared/bills/bill-paid-push.ts`) | `bill_payment_completed` · "{amount} paid." |
| `ticket_ended` | Guest | A pay ticket ended unpaid (the waiter or the timer ended it, or one side left), once per bill (`tellGuest` in `_shared/bills/pay-bill-end.ts`) | No push |
| `premier_renewal` | Whoever controls the renewal | A Premier year renews within seven days; the daily cron `cron-premier-renewal-reminders` writes it once per period (`_shared/premier/renewal-reminder.ts`) | `premier_renewal_reminder` · "Your Premier {tier} renews on {date} for {amount}." |
| `premier_renewal_failed` · `premier_ended` | The payer | A renewal payment failed (once per invoice), or Stripe's retries ran out (`_shared/premier/subscription-notices.ts`) | `premier_billing` · renewal failed / Premier ended |
| `premier_take_over` | The place's owner | A guest's Premier on the owner's place ended and the owner scheduled no take-over | `premier_billing` · "Subscribe to keep it Premier." |
| `credit_locked` | Each guest with credit at the place | The place's Commerce account ended. `commerce_account_terminate` writes it in the end's own transaction, once per guest, with the amount locked (`_shared/business/commerce-notices.ts`) | `commerce_ended` · "Your credit is locked. Mesita pays you when the restaurant pays Mesita." |
| `refund_funded` | Each guest with a [Refund](../tickets/refund.md) there | The restaurant paid its debt. A trigger on `commerce_accounts` writes it, once per refund; pushed by `_shared/refunds/refund-notices.ts` | `guest_payouts` · "The restaurant paid. Open your Refund to see what's next." |
| `refund_not_recovered` | Each guest with a Refund there that was not sent | Staff said the money [could not be recovered](../credit-lines/collection.md#when-the-money-cannot-be-recovered). A trigger on `commerce_accounts` writes it, once per refund | `guest_payouts` · "We couldn't recover your money from the restaurant, so we can't pay this Refund. We're sorry." |
| `refund_paid` · `refund_returned` | The guest | The payout reached their bank, or did not. A trigger on `payouts` writes it, once per payout | `guest_payouts` · "Your Refund was paid to your bank." / "Your Refund didn't reach your bank. Open it to see what's next." |
| `bank_changed` | Anyone Mesita pays | Another bank account replaced theirs. A trigger on `payees` writes it, once per change | `guest_payouts` · "Your bank account for payments from Mesita changed. If this wasn't you, write to us." |
| `commerce_ended` | The place's owner and editors, except whoever ended it | The same end, in the same transaction | `commerce_ended` · "Your Commerce account ended. Nothing sells on it anymore." |
| `guarantor_debt` | Who signed as the account's guarantor, unless they ended it | The same end, when something is owed, with the amount ([In collection](../credit-lines/collection.md#the-guarantors-page)) | `commerce_ended` · "Its Commerce account ended and it owes Mesita. You signed as its guarantor." |
| `bid_ended` | The guest who bid | Their bid closed unwon: the card was declined at a place's Accept (`failed`), or no place accepted in time (`expired`). Written once per bid by the trigger on `wallet_bids` (`wallet_bid_ended_notice`); pushed by `business-bid-accept` or the minute cron (`_shared/wallet/bid-guest-push.ts`, [The bid pushes](../bids/team-pushes.md)) | `bid_guest` · "Your card was declined, so your bid is closed. Nothing was charged." / "No place accepted your bid. Nothing was charged." |

A guest's own cancel writes no row. Amounts in a sentence are written by `moneyLabel` with their currency; a row that names no amount is not pushed, because a guessed number is worse than none. The Premier flows are [Premier](../premier/README.md); the money rows are [Credits](../credits/README.md) and [Pay bill](../pay-bill/README.md).

A reservation row is a copy of what the reservation already holds: a failed write is logged and never fails the run that recorded the outcome, and a row that was not written is not pushed. The reservation pushes go out whatever the guest chose on Reserve (app only, or app and call): an app guest has no other channel, and a call guest can miss the ring.

## Push without a row: bids to a place's team

When a guest sends a bid to a place, every live member of that place's team whose own **New bid** switch is on gets up to three pushes while the bid is live: "New bid · {amount} at {percent} · {minutes} minutes" at the start, "Bid now at {percent} · {credit} credit" halfway down the bonus's fall, and "Last 5 minutes: {amount} at {percent}". Only the minute cron `cron-bid-pushes` sends them (`_shared/wallet/bid-team-push.ts`), behind the `bids` flag and the admin switch `bid_team`. Each stage is claimed once per bid and place (`wallet_bid_team_push_claim`, three tries); a late tick sends only the highest stage due and skips the lower ones; the bid's status is read again just before sending, so an accepted bid gets nothing more. The guest who bid is never told by these (they hear how the bid ended, above), and a person on two teams named in one bid hears each stage once. The push opens Business › Bids on that bid. These pushes have no row and no catch-up. Bids themselves are [Bids](../bids/README.md).

## Calls

A reservation's news comes in the app. a2 phones the guest only when the place cancels a confirmed table; a booking from an older phone build that asked for a call is also rung on a confirmed table, on other times offered and on an end without a table ([A reservation's calls](../voice-agent/reservation-calls.md)). The reminder call before a table is off unless switched on in the console.

## Email

`_shared/integrations/email/email.ts` is the one email sender (Resend). It sends nothing until both `EMAIL_API_KEY` and `EMAIL_FROM` are set, and never throws.

- **Live:** a team invite. When the owner adds a member, the invited Google address gets one email with a link to `business.mesita.ai/join/<invite id>`, in a language picked from the place's currency, one per invite or Resend (`_shared/business/invite-email.ts`, [Invites](../managers/invites.md)).
- **Live:** after an admin approves or rejects a credit line, the owner gets one email at the address on the request (`_shared/admin/credit-line-notify.ts`), in a language picked from the line's currency, one per decision ([Credit lines](../credit-lines/README.md)).
- **Waiting:** when a Premier renewal fails and the place's owner is not the payer, a row goes to `premier_owner_emails`, an outbox. Nothing drains it yet, so those rows wait with `emailed_at` null.
- Stripe sends its own receipts and renewal emails to its customer, the payer.

## Text messages

Mesita sends text messages only for the sign-in code, through Twilio; `webhook-twilio-sms-status` records what became of each ([Sign-in](../sign-in/README.md)). No notice goes by SMS or WhatsApp.
