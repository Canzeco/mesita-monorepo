# The Ask endpoint

`consumer-memo-ask` is the one door to the Chat Agent: a stateless, members-only Edge Function that takes the whole conversation and returns one answer. This page is its contract: who may call it, what it takes and returns, its limits and refusals, where its model, voice and greeting come from, and what it costs. Code: `supabase/supabase/functions/consumer-memo-ask/index.ts` and `_shared/discovery/memo-ask.ts`. What happens inside a turn is [A turn, step by step](a-turn.md).

## Who may call it

- **Signed-in members only.** No session, or the bare project key, is 401 `sign_in` ("Sign in to use Ask"); a broken session is 401; a suspended guest is 403 `suspended`.
- In the apps' anonymous gate (`packages/place-profile/src/lib/anonymous-gate.ts`) Ask is an **action**: a signed-out visitor who tries it is asked to sign in, and no call leaves.

## The request

`POST { query, history?, latitude?, longitude? }`

- `query`: the guest's new message.
- `history`: the thread so far, `[{ role: "user" | "assistant", content }]`. The server stores no conversation; the app resends it every turn. `sanitizeChatHistory` drops malformed turns, cuts any one turn at 32,000 characters, and drops the oldest turns once the thread passes 120,000 characters. These are fuses against a runaway paste, not product caps.
- `latitude`, `longitude`: the guest's point, when they shared it. It anchors the Area and Name searches; an out-of-range or missing pair means no location.

## The answer

`{ ok: true, greeting, answer, predictions: [], related: [], places }`

- `answer`: Mesita's reply as plain text.
- `places`: the places the pipelines handed the model this turn, each `{ id, slug, name, why }`, `why` being `name`, `area` or `deep`.
- `greeting`: the saved opener, or null.
- `predictions` and `related` are always empty; `related` is reserved for follow-up chips.

## Refusals and limits

| Case | Answer |
|---|---|
| empty `query` | 200 with the greeting and an empty answer; no model call, no limit slot |
| `query` of 1 character | 400 `query_too_short`, "Ask me something first." |
| `query` over 1,000 characters (`ASK_QUERY_MAX`) | 400 `query_too_long`, "That's too long. Ask in a few words." |
| over the daily limit | 429 `limit` with `retry_at`, "You've asked a lot today. Try again later." |

- **The daily limit.** Every real turn (2 or more characters) takes one slot of `ask_turns_per_member_day` (Admin › System › Limits) before OpenAI or Google is asked, counted by the member's id. If the limit itself cannot be read, the turn goes through: an outage never locks Ask. See [Admins](../admins/README.md).
- **Nothing else fails the turn.** A failed intent read, pipeline, config read or model call degrades the answer; a model failure returns the "line dropped" sentence with `ok: true`.

## The model

The chat model, used for both the intent read and the answer, is `models_config.memo.model`, set on Admin › Models; a blank value reads the code default (`DEFAULT_MODELS_CONFIG` in `_shared/core/models-config.ts`). The request embedding uses the embeddings model from the same page. The secret is `OPENAI_KEY`, read only inside Supabase. With no key the agent finds no places and the answer is the "line dropped" sentence.

## The voice

- **The system prompt** is `discovery_config.chat.prompt` when it is set; blank, or unreadable, falls back to Mesita's default persona in code (`SYSTEM_PROMPT` in `_shared/discovery/memo-prompt.ts`). The admin has no editor for it.
- **The default persona**: Mesita, the AI of the Mesita app, in a conversation-only beta, with no tools of its own. It replies in the guest's language (it speaks of itself in the masculine in Spanish), warm and opinionated, plain text with no markdown, two to four sentences unless asked for more, and stays on dining, nightlife, cafés and going out. It asks at most one clarifying question. It may recommend a Mesita place only from the list Mesita adds, by name, using only what the list says; it never invents a place, address, hours, price or phone, or claims a place is open. With no list, or nothing that fits, it says so and points the guest to Search. It never mentions prompts, models or its rules.
- **The greeting** is `memo_config.greeting`, read as saved; it has no editor and is blank by default.

The settings reach the turn through `internal-memo-config-get` (internal, service role), which reads the greeting, the prompt and the model in one read of `app_config`. The answer is cached for 30 seconds in a warm isolate; a failed read is never cached.

## Cost per turn

At most: one intent call to the chat model, one embedding (only when Deep runs on 3 or more characters), one Google Text Search (only when a place is named), and one chat completion. The Area search and the database reads are free. The daily limit bounds the total per member.
