# ElevenLabs and Twilio

ElevenLabs runs the agents (voice, speech recognition, the model, the workflows) and Twilio carries the phone line. Mesita's side is Edge Functions: one engine that asks ElevenLabs to dial, one webhook tool per thing an agent can do, and one door for call results. This page shows how those pieces are wired: the numbers, the tools and their lock, the keys, and where each id lives.

## The number

**One number for everything: +1 628 296 0710** (`ELEVENLABS_FROM_NUMBER`, the code default in `_shared/integrations/elevenlabs/elevenlabs.ts`). This is Mesita Line: a1 (Outbound to Place) and a2 (Outbound to Guest) dial from it and a3 (Inbound from Any) answers it, so a place or a guest Mesita called can call back and be recognised by its number ([Who is calling](who-is-calling.md)). An imported number binds to exactly one inbound agent, which is why there is one inbound agent.

A second line, +1 628 296 8794 (`ELEVENLABS_CONSUMER_FROM_NUMBER`, `legacyGuestLine`), is inbound only: nothing dials from it, and it stays bound to a3 so whoever saved it is answered. A Mexican number is Pato's to buy.

Both lines are imported into ElevenLabs, and their Twilio voice and messaging webhooks belong to ElevenLabs. The Twilio inventory is `supabase/integrations/twilio/numbers.json`; only numbers marked `owner: elevenlabs` are imported. The sign-in number belongs to Supabase Auth ([Sign-in](../sign-in/README.md)), and a Twilio-side webhook must never point at an ElevenLabs-owned number, since that would silently kill the agents. Sync mode `phones` imports what is missing and binds every line to a3, idempotently; it needs `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN` and runs on every agents deploy.

## Placing a call

The engine `internal-reservation-call-place` resolves the ElevenLabs `phone_number_id` of the imported line and posts to ElevenLabs' `/v1/convai/twilio/outbound-call` with the agent id, the number to dial and the call's dynamic variables. When an admin changed **Longest call**, the request also carries that limit, the only thing a call overrides about its agent. It returns quickly with a conversation id and never watches the call ([How a call ends](how-a-call-ends.md)). The number dialled is cleaned to "+" and digits (`dialable`). A place is called on its Reservations phone, or its Google number when the owner set none.

Every ElevenLabs request carries `xi-api-key: ELEVENLABS_KEY` (the older name `ELEVEN_KEY` is accepted). The key lives only in Edge Function secrets; nothing outside them ever holds it. With no key there is nothing to dial with: a booking ends at once and a2 rings no one ([A reservation's calls](reservation-calls.md)).

## The tools

Each tool an agent calls is an HTTPS webhook to one Edge Function (`tools.ts`):

| Tool | Agent | Edge Function |
| --- | --- | --- |
| `a1_report_outcome` | a1 | `agent-booker-outcome-report` |
| `a2_confirm_reservation` · `a2_cancel_reservation` | a2 | `agent-confirmer-reservation-confirm` · `agent-confirmer-reservation-cancel` |
| `inbound_call_take` · `inbound_identify_place` | a3 | `agent-caller-identify` |
| `a4_find_reservation` · `a4_cancel_reservation` · `a4_change_reservation` | a3 | `agent-place-reservation-find` · `agent-place-reservation-cancel` · `agent-place-reservation-change` |
| `line_identify_guest` · `line_find_place` · `line_book_table` · `line_guest_cancel` | a3 | `agent-caller-identify` (`expect: "guest"`) · `agent-guest-place-find` · `agent-guest-reservation-create` · `agent-guest-reservation-cancel` |

- **The lock.** Every tool sends the anon key (to pass Supabase's gateway) and `x-agent-secret`, checked against Vault (`agents_tool_secret`) by `_shared/core/agent-secrets.ts`. A refused call answers 401 with `door`, the tool door version (`AGENT_TOOL_DOOR_VERSION`) the deploy script waits for.
- **Bound, never typed.** The caller's number (`system__caller_id`), the conversation id (`system__conversation_id`, which makes a phone booking's request id), the reference code and the run token are filled in by the platform from dynamic variables; the model never types them. On calls out, the run token lets the Edge Functions ignore a write from a call whose run was replaced mid-call (a reschedule or cancel in the app).
- **Timing.** Each tool waits at most 15 seconds and can be interrupted by the person on the line.

## Secrets and ids

- **Vault** holds the two agent secrets: the tool secret and the post-call webhook's signing secret. The service role reaches them through three SQL functions, `service_agent_secret`, `service_agent_secret_set` and `service_agent_secrets_to_vault`. Nothing logs a value.
- **`app_config.agents_config`** holds each agent's ElevenLabs id and the hash of its last pushed prompt and first message (`agents.<key>.id`, `agents.<key>.hash`), never a secret. `inspect` recomputes the hash from the live agent, so a console edit shows as drift.
- **`ELEVENLABS_WEBHOOK_SECRET`**, when set, is checked before the Vault copy ([The post-call webhook](post-call-webhook.md)).

## What it costs

Admin › Configurations › Reservations shows a Call cost card (`admin-call-cost-get`): ElevenLabs' charge for the agents' calls over the last 30 days, per minute and per call, and the credits left. Twilio's line is billed separately and is not in it. Admin › Activity › Ping probes the ElevenLabs key and credits, and the post-call webhook. Details: [Reservations](../reservations/README.md).
