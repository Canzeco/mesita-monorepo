# A2. The sign-in text message

## Who sends it

Supabase Auth makes the code and checks it; its Send SMS hook `webhook-auth-sms-send` hands that code to Twilio through one of two senders (MESITA-5855, `sendSignInSms` in `_shared/consumers/sign-in-code.ts`).

- **With the secret `TWILIO_VERIFY_SERVICE_SID` set**, the code goes to that Twilio Verify Service as a custom code (`Channel=sms`, `CustomCode`), so Twilio picks the sender per country and Auth still checks the code.
  - **A Resend cancels first** (MESITA-6619): Auth makes a new code on every resend, so before each post the hook cancels the number's pending Verify check (`POST Services/{sid}/Verifications/{To}` with `Status=canceled`, 3-second timeout). A 404 (no pending check, the usual first send) is fine. Any other answer, a timeout or a network error logs `verify_cancel_failed` (status, Twilio's code and link, never the number or the code) and the new code is posted anyway: a failed cancel never blocks sign-in.
- **Without it**, the Messaging Service (`TWILIO_MESSAGE_SERVICE_SID`, a US long code) texts "Your Mesita verification code is …" with a `StatusCallback`.

Switching Verify on (the secret, the Verify Service and its Event Streams sink) is MESITA-5913; the code for it, the cancel included, is in place and runs only once the secret is set. There is no Mexican sender of Mesita's own. Auth sends one code per number every 60 seconds; the hourly per-number limit below runs before either sender. An Auth test number never reaches the hook or Twilio.

## Each text's delivery is kept

When Twilio accepts a text, the hook writes one row of `sign_in_sms_deliveries` (`recordSignInDelivery`): the Twilio SID (SM… or VE…), the sender (`messaging` or `verify`), the number's country calling code and the status, never the number or the code. A failed write is logged (`delivery_record_failed`) and the guest still gets the code.

`webhook-twilio-sms-status` (verify_jwt off, gated by X-Twilio-Signature with `TWILIO_AUTH_TOKEN`) takes the Messaging status callbacks and Verify's Event Streams message events, and moves the row's status forward only through `sign_in_sms_delivery_status`: accepted, queued, sending, sent, then delivered, undelivered or failed, which share the last step. So a late "sent" never overwrites "delivered", and a later attempt's final status on one Verify SID replaces an earlier one. The table and the function are Edge-Function only (RLS on, no client grant).

Delivered, undelivered and failed per country are one SELECT: `select country_code, sender, status, count(*) from sign_in_sms_deliveries group by 1, 2, 3`. Texts sent before 2026-12-05 have no row and are read only in Twilio's message log.

**Measured 2026-12-04** (MESITA-5754): 7 accounts held a Mexican (+52) number and at most 5 real codes are known to have reached Mexican phones; there is no delivery rate yet.

**The rule:** judge on Twilio's log, +52 only, at least 20 messages in 30 days. At 95% or more delivered, the US long code stays. Under 95% delivered, or under 20 messages, the hook moves to Twilio Verify by setting the secret (MESITA-5913). A Mexican sender of Mesita's own comes only if Verify also stays under 95%. 30007 on a +52 message is the sign that a carrier filters the long code.

## Where a code may go

(MESITA-6174, MESITA-6607.) Before any slot is taken, `deliverSignInCode` checks the number with `signInDestinationAllowed`. SMS pumping (bots asking for codes to costly routes) is what this stops.

- **Countries:** only the calling codes in `SIGN_IN_ALLOWED_CALLING_CODES` are texted: +1, +52, +55, +54, +56, +57, +51, +34, +351, +44, +33, +49, +39.
- **+1 is US and Canada only:** +1 is the whole North American numbering plan. The area codes in `SIGN_IN_REFUSED_NANP_AREA_CODES` are refused: 242, 246, 264, 268, 284, 340, 345, 441, 473, 649, 658, 664, 670, 671, 684, 721, 758, 767, 784, 787, 809, 829, 849, 868, 869, 876, 939. These are the Caribbean and Atlantic islands (Jamaica 876, BVI 284, Turks and Caicos 649, the Dominican Republic 809/829/849 and others) and the US territories (Puerto Rico 787/939, USVI 340, Guam 671, Northern Marianas 670, American Samoa 684), where guests are not a market yet. Every other +1 area code is texted.
- **Refused:** no SMS and no slot of either limit is spent. The hook answers `http_code` 403 with "Sign-in codes by text are not available for this country yet." and logs `country_refused` with the calling code and, for +1, the three-digit area code, never the number.
- Twilio's Geo-Permissions (a console setting outside the repo) are a second fence; agents do not change them.

## At most 5 codes a number an hour

(MESITA-5758.) Before Twilio is called, `webhook-auth-sms-send` takes one slot of `sign_in_codes_per_phone_hour` (5 per 3600 seconds, edited on **Admin › Limits**, table `app_limits`) through `limit_take`. Every code counts: sign-in and `phone_change` alike, and a `phone_change` code counts against the new number. The subject is a keyed hash of the E.164 number (`limitSubjectHash`), never the number.

- **Refused:** no SMS goes out, the refusal writes one row in `app_limit_hits`, and the hook answers its 200-with-error shape with `http_code` 429 and "Too many codes for this number. Try again in N minutes." (N = whole minutes until the window frees, at least 1).
- **A broken counter never locks sign-in:** if `limit_take` fails or throws, the code is sent and `limit_take_failed` is logged. Log lines never carry the number or the code.
- The logic is `deliverSignInCode` in `_shared/consumers/sign-in-code.ts`, tested in Deno with the take, send and log steps passed in.
- **What the guest sees:** the sign-in form reads the hook's minutes (`otpLine` in `packages/place-profile/src/lib/phone-sign-in.ts`, synced to the phone): "Too many codes for this number. Try again in N minutes." (`signIn.tooManyCodes`), or "Try again in an hour." (`signIn.tooManyCodesLater`) when the refusal carries no minutes.
- **On production** (read 2026-12-09): `sign_in_codes_per_phone_hour` is on at 5 per 3600 s and `sign_in_codes_per_day` on at 10,000 per 86,400 s; no refusal is in `app_limit_hits` and no row in `sign_in_sms_deliveries` yet, so no code has reached a Mexican number through the hook since the table began.
- **Per device:** the hook receives no device id and no client IP, so per-device or per-IP protection is Supabase Auth's rate limits, which stay on: SMS sent per hour (project-wide), sign-ups and sign-ins per IP every 5 minutes, token verifications per IP every 5 minutes, and one code per number every 60 seconds (`[auth.sms] max_frequency`). config.toml sets none of the per-IP ones; the cloud values are the dashboard's (Auth › Rate Limits).

## Error codes

A refusal at send time, from either sender, comes back to the sign-in form with Twilio's number, which `packages/place-profile/src/lib/phone-sign-in.ts` (copied to the phone by `deno task sync-shared`) turns into words:

- 21211 and Verify's 60200: not a valid number
- 21408 and Verify's 60410: the country is not enabled on the Twilio account
- 21610: the number opted out
- 21612 and 21614: the number cannot get SMS
- Verify's 60205 and 30006: a landline
- Verify's 60203: too many codes for this number
- 30003: unreachable · 30005: no such number

Carrier filtering never shows at send time: it is 30007 (the carrier filtered the message) or 30008 (unknown) on a message Twilio already accepted, seen only in Twilio's log.
