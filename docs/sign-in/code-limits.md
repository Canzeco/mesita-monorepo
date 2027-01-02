# Where a code may go, and how many

Every text costs money, and bots ask for codes to costly numbers to make it (SMS pumping). So before Twilio is ever called, `deliverSignInCode` (`supabase/supabase/functions/_shared/consumers/sign-in-code.ts`, run by `webhook-auth-sms-send`) applies three fences in order: the number's country, a per-number hourly limit, and a daily limit for everyone. A refused code sends nothing. A broken counter never locks sign-in. These rules apply to every code, sign-in and an older phone build's `phone_change` alike.

## 1. Allowed countries

`signInDestinationAllowed` texts only the calling codes in `SIGN_IN_ALLOWED_CALLING_CODES`: +1, +52, +55, +54, +56, +57, +51, +34, +351, +44, +33, +49, +39.

**+1 means US and Canada only.** +1 is the whole North American numbering plan, so the area codes in `SIGN_IN_REFUSED_NANP_AREA_CODES` are refused: the Caribbean and Atlantic islands (Jamaica 876, the Dominican Republic 809/829/849, BVI 284, Turks and Caicos 649 and others) and the US territories (Puerto Rico 787/939, USVI 340, Guam 671, Northern Marianas 670, American Samoa 684). The full list is in the code. Every other +1 area code is texted.

**Refused:** no SMS, no slot of either limit spent, `http_code` 403 with "Sign-in codes by text are not available for this country yet.", and a log line `country_refused` with the calling code and, for +1, the area code, never the number.

Twilio's Geo-Permissions are a second fence in Twilio's console; agents do not change them.

## 2. Codes per number per hour

The number takes one slot of the limit `sign_in_codes_per_phone_hour` through `limit_take`. The limit's size lives in `app_limits` and is set on Admin › Limits ([Limits](../admins/limits.md)). A `phone_change` code counts against the new number.

- **The subject is a keyed hash** of the E.164 number (`limitSubjectHash`), keyed on the secret `PHONE_HASH_KEY`, never the service-role key, so rotating that key resets no count. With `PHONE_HASH_KEY` unset the hook fails closed: nothing is sent, it answers 500 and logs `hash_key_missing`.
- **Refused:** no SMS, one row in `app_limit_hits`, `http_code` 429 and "Too many codes for this number. Try again in N minutes." (N = whole minutes until a slot frees, at least 1).
- **What the guest sees:** the sign-in form reads the minutes out of that message (`otpLine` in `packages/place-profile/src/lib/phone-sign-in.ts`) and says "Too many codes for this number. Try again in N minutes.", or "Try again in an hour." when it carries none.

## 3. Codes per day, for everyone

Then one slot of `sign_in_codes_per_day`, a single count across all numbers, also set on Admin › Limits. Refused: no SMS, `http_code` 429 and "Sign-in codes are paused for now. Try again later."

## When a counter breaks

If `limit_take` fails or throws for either limit, the code is sent anyway and `limit_take_failed` is logged with the limit's key. Log lines never carry the number or the code.

## What Supabase Auth adds

Mesita Go adds a fourth fence before these three, an hourly limit for each visitor's address, since it asks for codes from its own server ([its door](../future/go-reservations.md#limits)).

The hook receives no device id and no client IP, so per-device and per-IP protection is Supabase Auth's own rate limits, which stay on in the cloud: SMS sent per hour (project-wide), sign-ups and sign-ins per IP, token checks per IP, and one code per number every 60 seconds. They are set in the Supabase dashboard (Auth › Rate Limits), together with CAPTCHA protection; `config.toml` carries only the 60-second rule for the local stack.

The logic is tested in Deno with the take, send and log steps passed in (`sign-in-code.test.ts`).
