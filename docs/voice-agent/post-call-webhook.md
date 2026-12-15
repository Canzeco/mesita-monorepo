# The post-call webhook

When a call finishes, or an outbound call never connects, ElevenLabs posts the conversation to Mesita's Edge Function `webhook-elevenlabs-post-call`. It is the fast way a call's result comes back; the minute cron is the slow net ([How a call ends](how-a-call-ends.md)). The webhook is registered from the repo, signed with a secret Mesita keeps in Vault, and every request it receives is counted.

## Registered from the repo

The spec is `_shared/reservations/reservationist/post-call-webhook.ts`: this project's function URL and the workspace events `transcript` and `call_initiation_failure`, delivered as `post_call_transcription` and `call_initiation_failure`. It is part of the spec hash and of `elevenlabs/fleet.json`. Mode `webhook` of `internal-reservationist-sync`, the last step of the agents deploy ([Code and deploy](code-and-deploy.md)), keeps the webhook whose id and secret are the saved ones and otherwise creates one.

- **It never adopts a webhook it did not create**, because ElevenLabs shows a signing secret only at creation. The new secret is saved in Vault (`elevenlabs_post_call_webhook_secret`; its description is the webhook id) before the webhook is selected, and the new webhook is deleted if the save fails. `{ "mode": "webhook", "recreate": true }` forces a new webhook and secret.
- **It reads back.** The mode re-enables a disabled webhook, sets exactly the two events and reads the workspace again. Drift left over, a replacement that cannot be created or saved, or a selected webhook whose secret is not the saved one answers 502 and fails the deploy; a webhook that stays disabled names `recreate` in its error.
- **A failed switch-over puts things back.** If selecting the new webhook fails, the run answers 502, restores the secret of the webhook ElevenLabs still signs with and deletes the new one, so results keep being accepted. When the workspace cannot be read after that failure, the run restores and deletes nothing: the new secret stays saved, the old webhook stays as it was, and the next run selects the saved webhook first. Until then, events signed by the old webhook are refused and the minute cron reads each call. A new webhook is reported deleted only when ElevenLabs answered the delete (or 404). A settings change answered 200 that still reads back the old webhook answers 502 with drift naming `recreate`.
- **Retired doors are cleaned.** Once the saved webhook is selected, every other workspace webhook pointing at a retired function of this project (`POST_CALL_WEBHOOK.retired`: `eleven-webhook-post-call`) is deleted, under either host form (`https://<ref>.supabase.co/functions/v1/<name>` or `https://<ref>.functions.supabase.co/<name>`), with any query string, case or trailing slash (`projectFunctionAt`). Another project's webhook is never touched.
- **Every answer says what it saw.** Every answer, a failure too, carries `webhooks`: each workspace webhook the run saw, its URL without query string or user info, and whether it ends `selected`, `kept`, `deleted` or `gone`. `supabase/scripts/sync-agents.sh` prints the list, the actions and the drift into the deploy log and job summary.

## What the function accepts

`verify_jwt` is off, because ElevenLabs holds no Supabase token; the gate is ElevenLabs' HMAC signature (`ElevenLabs-Signature: t=<secs>,v0=<hex>` over `<t>.<raw body>`, checked in `_shared/reservations/call-signature.ts`). In order:

1. A non-POST answers 405 with `door`, the version (`POST_CALL_DOOR_VERSION`) the deploy script waits for. A body over 5 MB answers 413.
2. No signature header, or a malformed one, answers 400 before anything is read.
3. The signature is checked against `ELEVENLABS_WEBHOOK_SECRET` when that env var is set, then against the secret in Vault.
4. An accepted event is matched to its ticket and leg by conversation id (the booking call, the guest call, a notice or the reminder) and applied through the call-result door. An event that owes nothing (an inbound a3 call, a second delivery) answers 200 `ignored`. A database failure answers 500, and ElevenLabs retries.

Every request past the size check is counted in `webhook_receipts` as `accepted`, `not_configured` (503: no secret anywhere), `config_read_failed` (503: the saved secret could not be read), `bad_signature` (400) or `stale_event` (400: signed more than 30 minutes ago), one row per outcome and hour, kept 30 days. Old rows are pruned when a request opens a new hour row. With no secret the door changes nothing, and the cron's read settles every call meanwhile.

## Watching it

Admin › Activity › Ping has the card "ElevenLabs post-call webhook" (`_shared/admin/api-health-post-call-webhook.ts`, run by `admin-api-health-check`): whether a secret is present, the registration read live from ElevenLabs against the spec plus ElevenLabs' record of its last failed delivery, the last accepted event, and anything refused in the last day. The two ElevenLabs reads share one probe deadline, body included, so a hanging ElevenLabs reads the registration as unverified; the card names a timeout only for the read that timed out. `config_read_failed` degrades the card like `not_configured`. A refused request counts against ElevenLabs only when ElevenLabs also reports a failed delivery, since the URL is public.
