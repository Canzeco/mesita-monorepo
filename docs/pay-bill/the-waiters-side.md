# The waiter's key and cancel

A waiter has no account, no name and no code, and no phone is paired: anyone who scans the guest's QR can send the bill and take the payment (Pato, 2026-12-15, MESITA-7118). The scan gives the phone a short-lived scan token for that place, and the guest's own answer is the check on every bill. This page covers the scan token, how Mesita signs every waiter of a place out, and how a waiter cancels with a reason. The page itself is [Mesita Service, the waiter's page](mesita-service.md).

## The scan token

`service-sign-in` (`{ token | bill_id }`) answers a `staff_token` for the place of the guest's live QR, or of a bill the waiter started (up to 3 hours old). The token is `s2.<exp>.<place id>.<epoch>.<jti>.<mac>`, good for three hours, minted by `mintScanToken` in `_shared/bills/scan-token.ts`. The mac is HMAC-SHA-256 over place, expiry, epoch and jti; its key is the Edge Function secret `SCAN_TOKEN_SECRET`, or the service-role key while that secret is unset (`scanTokenSecret`). Setting the secret later changes the key, so every live waiter token stops working once and the waiters scan again.

Every other `service-*` door reads the token (`billStaff`). A wrong shape, place, signature or expiry, or an epoch that is not the place's current one, answers 403 `scan_needed`. The old shape `s1.` carries no epoch and is refused. A call that carries the session of the QR's or bill's own guest is refused 403 `own_bill` at sign-in and at every waiter door that writes the bill ([A guest is never their own waiter](pay-is-waiter-led.md#a-guest-is-never-their-own-waiter)). The token only says which place the phone bills for: `service-bill-send` takes the token, the bill, its version and the amounts (`bill_cents`, `tip_cents`) and nothing else; no bill row names a waiter, and Monitor's Visits rows name none.

## Signing every waiter out

The place's epoch is `place_scan_epochs.epoch` (one row per place; none reads 0; RLS on, no policy, service role only), read by `readScanEpoch` at every sign-in and every waiter call. It is the off switch: Mesita staff sign every waiter of a place out by calling `place_scan_epoch_bump(place, by)` in SQL with the service role (not granted to `anon` or `authenticated`). It is a single upsert, so two bumps at once both count; a place that is gone answers null and writes nothing. Every token minted before the bump is refused; the waiter scans again. Bills already open are untouched.

## Cancelling with a reason

On `/pay/<token>` and `/bill/<id>`, the ✕ opens one picker, `CancelPicker` in `apps/web-service/src/components/TicketClock.tsx`: the six waiter reasons (`WAITER_CANCEL_REASONS` in the ticket catalog) as six large buttons, two to a row:

Not the same person · Wrong amount · Guest left · Technical problem · Guest asked to cancel · Other

One tap cancels through `service-bill-close` with `action: "cancel"` and that `reason`. Other opens one optional note of at most 140 characters (`WAITER_CANCEL_NOTE_MAX`) and Cancel checkout; the note is offered nowhere else, trimmed, and sent only when not blank. Keep going closes the picker and cancels nothing. `closeBill` in `src/lib/bill-api.ts` takes the reason as a required argument, so no cancel leaves the page without one, and the server refuses a cancel with none ([Visit cancel reasons](visit-cancel-reasons.md)).

The waiter's ended screen has a red "Checkout ended" box: the stored reason in staff words ("Guest disconnected", "Wrong amount"), "Mesita charged nothing.", and Send again under it. The guest's red screen says it in guest words. The staff labels are web-service's `reason.*` keys, read by `reasonLabel` in `apps/web-service/src/i18n/words.ts`, in English, Spanish or Portuguese by the browser's language ([Languages](../languages/README.md)).
