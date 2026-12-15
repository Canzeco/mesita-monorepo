# The waiter's key and cancel

A waiter has no account, no name and no code. The waiter's phone is paired with the place once, by its owner; on a paired phone the guest's QR is the key: scanning it gives the phone a short-lived scan token for that place, and the guest's own Pay is the check on every bill. This page covers paired phones, the scan token, how Mesita signs every waiter of a place out, the "Is this your guest?" step, and how a waiter cancels with a reason. The page itself is [Mesita Service, the waiter's page](mesita-service.md).

## Paired waiter phones

The guest's phone holds its own QR token, so without a check on the waiter's side a hand-made call with no session could be any waiter: open a bill on the guest's own QR, send any amount and Receive it (MESITA-6780). So only a phone the place's owner paired is a waiter.

- **Pairing.** On General › Waiter phones (web and the phone's Business side) the owner or Mesita staff taps Pair a phone. `business-waiter-pair-start` answers a link `service.mesita.ai/pair/<token>`, shown as a QR: `p1.<exp>.<place id>.<jti>.<mac>`, good for 15 minutes, signed with the scan-token secret under its own prefix (`_shared/bills/waiter-phones.ts`). The waiter phone scans it; `/pair/<token>` calls `service-phone-pair`, which stores one row in `place_waiter_phones` (the key's SHA-256, the pairing's jti, a label from the browser: iPhone, Android phone) and answers the key. The jti is unique, so one QR pairs one phone once (409 `already_used`); an expired QR is 404 `pair_gone`. A place keeps at most 50 live phones.
- **The key.** The phone keeps the key in localStorage, one per place it is paired with (`src/lib/waiter-phone.ts`); only its hash is on the server. Every sign-in sends the keys as `phone_keys`.
- **The list.** Any member reads the phones (`business-waiter-phones-list`): label, paired, last used (stamped at each sign-in). The owner and staff pair and remove.
- **Removing.** `business-waiter-phone-remove` stamps `removed_at` and bumps the place's scan epoch, so the removed phone's live token dies at once; the other paired phones sign in again silently on their next call.

`place_waiter_phones` is EF-only (RLS on, no policy); `_shared/bills/waiter-phones.ts` is its one writer.

## The scan token

`service-sign-in` (`{ token | bill_id, phone_keys }`) answers a `staff_token` for the place of the guest's live QR, or of a bill the waiter started (up to 3 hours old), only when one of `phone_keys` is a live paired phone of that place; otherwise 403 `pair_needed`, with the place's name, and the page says to ask the owner to pair the phone. The token is `s2.<exp>.<place id>.<epoch>.<jti>.<mac>`, good for three hours, minted by `mintScanToken` in `_shared/bills/scan-token.ts`. The mac is HMAC-SHA-256 over place, expiry, epoch and jti; its key is the Edge Function secret `SCAN_TOKEN_SECRET`, or the service-role key while that secret is unset (`scanTokenSecret`). Setting the secret later changes the key, so every live waiter token stops working once and the waiters scan again.

Every other `service-*` door reads the token (`billStaff`). A wrong shape, place, signature or expiry, or an epoch that is not the place's current one, answers 403 `scan_needed`. The old shape `s1.` carries no epoch and is refused. A call that carries the session of the QR's or bill's own guest is refused 403 `own_bill` at sign-in and at every waiter door that writes the bill ([A guest is never their own waiter](pay-is-waiter-led.md#a-guest-is-never-their-own-waiter)). The token only says which place the phone bills for: `service-bill-send` takes the token, the bill, its version and the amounts (`bill_cents`, `tip_cents`) and nothing else; no bill row names a waiter, and Monitor's Visits rows name none.

## Signing every waiter out

The place's epoch is `place_scan_epochs.epoch` (one row per place; none reads 0; RLS on, no policy, service role only), read by `readScanEpoch` at every sign-in and every waiter call. It is the off switch. Removing a paired phone in Business bumps it (`business-waiter-phone-remove`); Mesita staff can also sign every waiter of a place out by calling `place_scan_epoch_bump(place, by)` in SQL with the service role (not granted to `anon` or `authenticated`). It is a single upsert, so two bumps at once both count; a place that is gone answers null and writes nothing. Every token minted before the bump is refused; a paired phone signs in again on its own, a removed one cannot. Bills already open are untouched.

## "Is this your guest?"

The scan opens one screen with the guest's photo and first name, "Yes, this is my guest" beside "Not this guest" (`GuestCheck` in `apps/web-service/src/components/BillEntry.tsx`). Yes opens the amount. "Not this guest" cancels at once through `service-bill-close` with the reason `not_same_person`, with no picker. Every checkout asks it; no switch skips it.

## Cancelling with a reason

On `/pay/<token>` and `/bill/<id>`, the ✕ (and Cancel on the Payment screen) opens one picker, `CancelPicker` in `apps/web-service/src/components/TicketClock.tsx`: the six waiter reasons (`WAITER_CANCEL_REASONS` in the ticket catalog) as six large buttons, two to a row:

Not the same person · Wrong amount · Guest left · Technical problem · Guest asked to cancel · Other

One tap cancels through `service-bill-close` with `action: "cancel"` and that `reason`. Other opens one optional note of at most 140 characters (`WAITER_CANCEL_NOTE_MAX`) and Cancel checkout; the note is offered nowhere else, trimmed, and sent only when not blank. Keep going closes the picker and cancels nothing. `closeBill` in `src/lib/bill-api.ts` takes the reason as a required argument, so no cancel leaves the page without one, and the server refuses a cancel with none ([Visit cancel reasons](visit-cancel-reasons.md)).

The waiter's ended screen is a full red "Checkout ended" page: the stored reason in staff words ("Guest disconnected", "Wrong amount"), "nothing was charged", a line to scan the guest's QR again, and Send again. After "Not this guest" on `/pay/<token>` the page shows its own red "Checkout ended" with that reason. The guest's red screen says it in guest words. The staff labels are web-service's `reason.*` keys, read by `reasonLabel` in `apps/web-service/src/i18n/words.ts`, in English, Spanish or Portuguese by the browser's language ([Languages](../languages/README.md)).
