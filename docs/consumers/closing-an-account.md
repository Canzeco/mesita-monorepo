# Closing an account

A guest closes their own account from Me › Settings › Delete account. Closing stops every charge first, then clears the person while keeping the money and reservation history that places and Mesita still need. If Mesita cannot be sure nothing will bill the guest again, the account stays open and the guest is told to try again. The door is `consumer-account-delete`; the work is `deleteConsumerAccount` in `supabase/supabase/functions/_shared/consumers/delete-history-free.ts`, the one blessed way to close.

## Who may close

The phone's Delete account page asks first, then calls `consumer-account-delete`. One Google account can span the guest app, Business and Admin, so the function refuses before touching Stripe or the account (`closeGuard` in `_shared/consumers/close-guard.ts`, shared with the operator's close below):

- 409 `runs_a_place`: the account manages a place.
- 409 `is_admin`: the account is a super admin.

A guest Mesita still has to pay for locked credit ([Terminate a Partner account](../credit-lines/terminate-a-commerce-account.md)) is warned once: 409 `unpaid_refund` with `refunds`, one `{ currency, amount_cents }` per currency, and `refund_ids`. The phone says "Mesita still has to pay you" with the amounts, and that a deleted account cannot add the bank account the money is paid to; **See my Refund** opens [the ticket](../tickets/refund.md). Deleting anyway sends `{ confirm_unpaid_refund: true }`. Credit Mesita [could not recover](../credit-lines/collection.md#when-the-money-cannot-be-recovered) is not in the warning: nothing is left to pay. The refund rows stay (`commerce_refunds` is in `HISTORY`), so the place's debt does not change.

## Step 1: stop every charge

In this order, before anything is cleared:

1. **Mesita One ends at once.** `endGuestPlan` (`_shared/consumers/guest-plan.ts`) expires any open Mesita One Checkout, then cancels immediately (not at period end, nothing refunded) the subscription on file (`plan_stripe_subscription`, with the key of `plan_livemode`) and every other live Mesita One subscription on the guest's Stripe customers. A subscription already over counts as ended, so two closes at once both succeed. 503 `stripe_unavailable` when the needed key is not set, 502 `plan_cancel_failed` when Stripe fails; either way the account stays open. An operator's grant has nothing to cancel.
2. **Other invoices keep being collected.** A Stripe cancel stops every open invoice of the customer, so each cancel is followed by `resumeOtherCollection` ([Premier subscriptions](../premier/subscriptions.md#other-invoices-keep-being-collected)). A failure there is logged (`collection_resume_failed`) and never blocks the close.

If a later step fails, the plan is already ended: the row says Free, the account stays open with a 500, and a retry finishes the close.

## Step 2: clear the person

The lists live in `delete-history-free.ts`, and a pgTAP test (`consumer_fk_classification`) classifies every foreign key to `consumers` or `auth.users` into one of them, with a Deno test pinning the two together.

- **`HISTORY`** stays, because it records money or a visit: `reservations`, `pay_bills`, `premier_refill_purchases`, `place_creation_payments`, `wallet_entries`, `wallet_gifts` (sender and recipient), `wallet_loyalty_cards`, `wallet_payments`, `wallet_purchases`, `wallet_bids`, `commerce_refunds` and `payees` (the person [Mesita pays in their bank](../disputes-and-refunds/paying-people.md); their record at Stripe stays too, since money may still be owed). These reference the guest with ON DELETE RESTRICT.
- **A guarantor's signature** (`commerce_guarantors`) stays whole, name and phone included, as the owner's does: it is a contract ([The guarantor](../credit-lines/the-guarantor.md)). It has no foreign key to the guest, so it is in none of these lists.
- **`PERSONAL`** rows are deleted: saved addresses, calendar feeds, notifications, push tokens, `consumer_instagram` and its claims, share codes and signups, pay codes, place activity, events, shares and requests, place-creation attempts, verification codes and sends, requests to join a team, Social blocks, every report they sent ([Reports](../admins/reports.md)), business search attempts, their Mesita Business profile, handovers and transfer counts, and `consumer_stripe_customers` (see below).
- **`SCRUBBED`:** `place_verification_requests` keep the row but lose the name and contact.
- **`NULLED`:** analytics, place-open and funnel events keep the count with a null person.
- **Rewards rows** (`reward_memberships`, `reward_events`, `place_visits`, and the phones in `reward_pass_devices`) are deleted by the database, not by the Edge Function (MESITA-8192): the trigger `consumers_close_drops_reward_rows` runs when `deleted_at` is set, and goes with the tables ([What is left of Rewards](../operations/gone.md#what-is-left-of-rewards)). A hard close cascades them.
- **History copies are scrubbed:** reservations lose `guest_first_name`, `guest_last_name` and `consumer_phone`; `pay_bills.guest_label` becomes "Guest".

Then:

- **Stripe customers** are deleted at Stripe, then their rows. A customer Stripe refuses keeps its row and is logged; `cron-premier-sync` retries it every 5 minutes (`sweepClosedPayerCustomers`). Nothing keeps a customer alive on purpose any more: the Premier subscriptions that once did are gone (MESITA-7315).
- **Soft or hard.** A guest with history gets a soft close: the row keeps its id with `deleted_at` set and name, sex, birth, photo and phone cleared. A guest with no history gets a hard close: the Auth user is deleted and `consumers` cascades.
- **The Auth user** (soft close) gets a tombstone email, a long ban and a freed phone, so the same phone or Google account can make a new account. Sign-in links go through the service-only `consumer_auth_identities_delete`, which also empties `auth.users.raw_user_meta_data`. A phone that cannot be freed fails the close (`ok: false`) after one full attempt and one phone-only retry.

A closed account that tries to sign in again gets 410 `account_deleted` ("This account is closed.").

## Closed by an operator

A super admin can close one guest's account from Admin › Objects › Consumers: **Delete account** at the end of the guest's row opens a dialog that names the guest and says it cannot be undone. The door is `admin-consumer-delete` (body `{ consumerId, confirmUnpaidRefund? }`); the work is `adminCloseConsumer` in `_shared/admin/consumer-close.ts`. It is the guest's own close, run for them: the same `closeGuard`, the same unpaid-refund warning, the same `deleteConsumerAccount`, so Mesita One ends first, history stays and nothing is refunded. There is no other way to delete a guest, and no hard delete of history.

- 409 `is_admin` and `runs_a_place`, as above.
- 409 `test_guest`: the test guest keeps its account, so smoke tests keep working. The row shows no button.
- 409 `unpaid_refund` with the amounts: the dialog names them and asks once more; **Delete anyway** sends `confirmUnpaidRefund: true`.
- 410 `account_deleted` for an account already closed (its row shows no button), 404 `not_found` for an unknown id.
- 503 / 502 when Mesita One cannot be ended at Stripe; the account stays open.

Each close, done or failed after the guard, writes one `admin_operator_events` row (verb `edit`, `detail.action` `consumer_close`, the guest's id and the mode) naming the admin. A place is never deleted this way: Admin archives it (`admin-place-delete`, [Place states](../places/place-states.md)).
