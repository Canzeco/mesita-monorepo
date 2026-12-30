# Auth settings

Production's Auth settings that are not secret live in one file, `supabase/supabase/auth-settings.json`: the site address, the allowed redirect addresses, which sign-in methods are on, manual linking, session lengths, rate limits and leaked-password protection. The names are the Management API's. Nobody changes them in the Supabase dashboard; the file is changed by PR and the merge writes it.

## Changing a redirect address

Add or remove the line in `uri_allow_list` in `supabase/supabase/auth-settings.json` and open a PR. The PR's `deno lint · test` check prints what the merge will change. After the merge the `supabase auth` workflow writes the new list to production, reads it back, and prints what came and went. Any other setting in the file changes the same way.

## What the workflow does

`.github/workflows/supabase-auth.yml` runs `deno task auth-settings` (from `supabase/`), only on `main`, because it holds the access token.

- **On a merge** it writes only the settings that merge changed, and only while production still holds their old value. If production holds anything else, somebody changed it by hand: the run writes nothing, names the setting and goes red.
- **Every day** at 08:47 UTC it compares and writes nothing. Red means drift.
- **A setting new to the file** is compared, never written: put production's real value first, change it in a later PR.
- **An unknown name is refused**, on the PR if it is not in `KEYS` (`_shared/guards/auth-settings.ts`), on `main` if the API does not have it. Adding a setting is a line in `KEYS` and a line in the file. A secret is never added: the repo and its logs are public.

When it is red for drift, either keep production's value, by putting it in the file by PR, or keep the file's: `gh workflow run supabase-auth.yml -f restore=true` writes the file over production.

Two units to know: sessions are in hours and 0 is never; `rate_limit_token_refresh`, `rate_limit_verify` and `rate_limit_otp` count per IP address in five minutes, while the email and text limits count per hour for the whole project.

## What stays in the dashboard

Secrets, set by hand by Pato: `external_apple_secret`, `external_google_secret`, `sms_twilio_auth_token` (with its account and service ids), `hook_send_sms_secrets`, `sms_test_otp` (test numbers and their codes), and, once in use, `smtp_pass` and `security_captcha_secret`.

Settings that are not secret and are not in the file yet: the Send SMS hook's address, the email and text templates, the length and life of a code, the password rules, two-step sign-in, captcha on or off, and the Apple and Google client ids.
