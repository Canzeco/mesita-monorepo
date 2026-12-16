# The Ask endpoint

`consumer-memo-ask` is the one door to the Chat Agent: a stateless, members-only Edge Function that takes the whole conversation and returns one answer. This page is its contract: who may call it, what it takes and returns, its limits and refusals, where its model, voice and greeting come from, and what it costs. Code: `supabase/supabase/functions/consumer-memo-ask/index.ts` and `_shared/discovery/memo-ask.ts`. What happens inside a turn is [A turn, step by step](a-turn.md).

## Who may call it

- **Signed-in members only.** No session, or the bare project key, is 401 `sign_in` ("Sign in to use Ask"); a broken session is 401; a suspended guest is 403 `suspended`.
- In the apps' anonymous gate (`packages/place-profile/src/lib/anonymous-gate.ts`) Ask is an **action**: a signed-out visitor who tries it is asked to sign in, and no call leaves.

## The request

`POST { query, history?, latitude?, longitude?, seen? }`

- `query`: the guest's new message.
- `history`: the thread so far, `[{ role: "user" | "assistant", content }]`. The server stores no conversation; the app resends it every turn. `sanitizeChatHistory` drops malformed turns, cuts any one turn at 32,000 characters, and drops the oldest turns once the thread passes 120,000 characters. These are fuses against a runaway paste, not product caps.
- `latitude`, `longitude`: the guest's point. It anchors the searches; an out-of-range or missing pair means no location.
- `seen`: the ids of the places this chat already named. They are read again as a guest may see them, so an id grants nothing.

## The answer

`{ ok: true, greeting, answer, predictions: [], related: [], places, proposal }`

- `answer`: Mesita's reply as plain text.
- `places`: the places the answer names, at most 5, each `{ id, slug, name, address, photo, takes_reservations }`.
- `proposal`: null, or the card to tap: `{ kind: "book" | "change" | "cancel", place_id, place_name, timezone, reserved_at, party_size, … }`, with `first_name`, `last_name` and `notes` to book and `reservation_id` to change or cancel (`ChatProposal` in `chat-tools.ts`).
- `greeting`: the saved opener, or null.
- `predictions` and `related` are always empty.

## Refusals and limits

| Case | Answer |
|---|---|
| empty `query` | 200 with the greeting and an empty answer; no model call, no limit slot |
| `query` of 1 character | 400 `query_too_short`, "Ask me something first." |
| `query` over 1,000 characters (`ASK_QUERY_MAX`) | 400 `query_too_long`, "That's too long. Ask in a few words." |
| over the daily limit | 429 `limit` with `retry_at`, "You've asked a lot today. Try again later." |

- **The daily limit.** Every real turn (2 or more characters) takes one slot of `ask_turns_per_member_day` (Admin › System › Limits) before OpenAI or Google is asked, counted by the member's id. If the limit itself cannot be read, the turn goes through: an outage never locks Ask. See [Admins](../admins/README.md).
- **Nothing else fails the turn.** A failed tool, config read or model call degrades the answer; a model failure returns the "line dropped" sentence with `ok: true`.

## The model

The chat model is `models_config.memo.model`, set on Admin › Models; a blank value reads the code default (`DEFAULT_MODELS_CONFIG` in `_shared/core/models-config.ts`). The request embedding uses the embeddings model from the same page. The secret is `OPENAI_KEY`, read only inside Supabase. With no key the answer is the "line dropped" sentence.

## The voice

- **The persona** is `discovery_config.chat.prompt` when it is set; blank, or unreadable, falls back to the one in code (`SYSTEM_PROMPT` in `_shared/discovery/memo-prompt.ts`). The admin has no editor for it. The default is Mesita, the AI of the app: the guest's language (masculine in Spanish), warm and direct, plain text, one to three sentences, one question at a time, only places, going out and tables.
- **The rules** (`CHAT_RULES`) always follow the persona, whatever is saved: look it up before saying it, never invent, never say how many stars a place has, name at most 3 places, and never say a table is booked, changed or cancelled, only that the button on the card sends it.
- **The greeting** is `memo_config.greeting`, read as saved; it has no editor and is blank by default.

The settings reach the turn through `internal-memo-config-get` (internal, service role), which reads the greeting, the prompt and the model in one read of `app_config`. The answer is cached for 30 seconds in a warm isolate; a failed read is never cached.

## Cost per turn

At most 6 chat completions (5 rounds of tools and the answer), 4 Google Text Searches, and one embedding for each search of a kind or quality. A question the thread already answers costs one completion. The database reads are free. The daily limit bounds the total per member.
