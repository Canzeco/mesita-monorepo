# The sign-in text message

Supabase Auth makes every phone code and checks it; Mesita only delivers it. Auth's Send SMS hook calls the Edge Function `webhook-auth-sms-send`, which checks where the code may go and how many have been sent ([Where a code may go, and how many](code-limits.md)), then hands the code to Twilio through one of two senders. Each text Twilio accepts gets one row in `sign_in_sms_deliveries`, and Twilio's later status reports move that row forward, so delivery per country is one query away. The logic is `supabase/supabase/functions/_shared/consumers/sign-in-code.ts`.

## The hook

`webhook-auth-sms-send` is called by Supabase Auth only, signed with `SEND_SMS_HOOK_SECRET` (Standard Webhooks); a bad signature is refused. Auth reads a hook's error only from a 200, so every refusal is a 200 carrying `{ error: { http_code, message } }`, and Auth shows the message. The code goes to the number Auth puts in `sms.phone`: for a phone being added on the Phone page, the new number. A repeated `webhook-id` is a replay and is refused (409). An Auth test number never reaches the hook. Auth itself allows one code per number every 60 seconds.

## The two senders

`sendSignInSms` picks by one secret:

- **`TWILIO_VERIFY_SERVICE_SID` set:** the code goes to that Twilio Verify Service as a custom code (`Channel=sms`, `CustomCode`), so Twilio picks a sender per country while Auth still checks the code. Auth makes a new code on every resend, so before each send the hook cancels the number's pending Verify check (`Status=canceled`, 3-second timeout). A 404 (nothing pending) is normal. Any other answer, a timeout or a network error logs `verify_cancel_failed` (status, Twilio's code and link, never the number or the code) and the new code is sent anyway.
- **Not set:** the Twilio Messaging Service (`TWILIO_MESSAGE_SERVICE_SID`, a US long code) texts "Your Mesita code is 123456", followed by the line `@mesita.ai #123456` so a browser can fill the code in, with a status callback.

Mesita has no Mexican sender of its own. **The rule for switching:** judge on Twilio's log, +52 numbers only, at least 20 messages in 30 days. At 95% delivered or more, the long code stays. Under 95%, or under 20 messages, set the Verify secret. A Mexican sender of Mesita's own comes only if Verify also stays under 95%. Error 30007 on a +52 message is the sign a carrier filters the long code.

If Twilio refuses the send, the hook logs `sms_failed` with Twilio's code and link (never its message, which can quote the number) and answers 422 (a 4xx from Twilio) or 502.

## Each text's delivery is kept

When Twilio accepts a text, `recordSignInDelivery` writes one row of `sign_in_sms_deliveries`: the Twilio SID (`SM…` or `VE…`), the sender (`messaging` or `verify`), the number's country calling code, the status and any error code. Never the number or the code. A failed write logs `delivery_record_failed`; the guest still gets the code.

`webhook-twilio-sms-status` takes the Messaging Service's status callbacks and Verify's Event Streams message events. It has `verify_jwt` off and is gated by `X-Twilio-Signature` with `TWILIO_AUTH_TOKEN` (503 `not_configured` without it, 403 `bad_signature`). It moves a row only forward through `sign_in_sms_delivery_status`: accepted, queued, sending, sent, then delivered, undelivered or failed, which share the last step. So a late "sent" never overwrites "delivered", and a later final status on one Verify SID replaces an earlier one. A SID it does not know is ignored. The table and the function are Edge-Function only.

Delivery per country is one query:

```sql
select country_code, sender, status, count(*) from sign_in_sms_deliveries group by 1, 2, 3;
```

Texts sent before 2026-12-05 have no row and are read only in Twilio's message log.

## Error codes the guest sees

A refusal at send time comes back to the sign-in form with Twilio's number, which `otpLine` in `packages/place-profile/src/lib/phone-sign-in.ts` (copied to the phone) turns into words:

- 21211, 60200: not a valid number
- 21408: Mesita cannot text that country yet
- 21610: the number opted out (reply START)
- 21612, 60410: Mesita cannot deliver a code to that number
- 21614: the number cannot receive SMS
- 30006, 60205: a landline
- 60203: too many codes for this number
- 30003: unreachable · 30005: no such number

A refusal no rule knows reads a generic line, never Twilio's English. Carrier filtering never shows at send time: it is 30007 (filtered) or 30008 (unknown) on a message Twilio already accepted, seen only in Twilio's log and in the row's error code.
