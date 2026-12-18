# The Ask endpoint

`consumer-memo-ask` is the one door to the Chat Agent: a stateless Edge Function, for guests and for visitors of mesita.ai, that takes the whole conversation and returns one answer. This page is its contract: who may call it, what it takes and returns, its limits and refusals, where its model, voice and greeting come from, and what it costs. Code: `supabase/supabase/functions/consumer-memo-ask/index.ts` and `_shared/discovery/memo-ask.ts`. What happens inside a turn is [A turn, step by step](a-turn.md).

## Who may call it

- **A guest, or a visitor with no account.** No session, or the bare project key, is a visitor: the guest web's chat (MESITA-7170). A broken session is 401; a suspended guest is 403 `suspended`.
- **A visitor only looks.** They get the five tools that find places and check hours, `proposal` is always null, and the rules tell Memo to send them to Reserve on the place's card, which opens the app. The server refuses the other four tools whatever the model asks ([The tools](tools.md)).
- In the apps' anonymous gate (`packages/place-profile/src/lib/anonymous-gate.ts`) Ask is **open**. The phone has no signed-out chat: it opens on sign-in.

## The request

`POST { query, history?, latitude?, longitude?, seen? }`

- `query`: the guest's new message.
- `history`: the thread so far, `[{ role: "user" | "assistant", content }]`. The server stores no conversation; the app resends it every turn. `sanitizeChatHistory` drops malformed turns, cuts any one turn at 32,000 characters, and drops the oldest turns once the thread passes 120,000 characters (24,000 for a visitor). These are fuses against a runaway paste, not product caps.
- `latitude`, `longitude`: the guest's point. It anchors the searches; an out-of-range or missing pair means no location.
- `seen`: the ids of the places this chat already named. They are read again as a guest may see them, so an id grants nothing.

## The answer

`{ ok: true, greeting, answer, predictions: [], related: [], places, proposal }`

- `answer`: Mesita's reply as plain text.
- `places`: the places the answer names, at most 5, each `{ id, slug, name, address, photo, kind, hours, timezone, takes_reservations }`. `photo` is the owner's picture, else the cover; the app reads Open or Closed from `hours` and `timezone`, as on every card.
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

- **The daily limit.** Every real turn (2 or more characters) takes one slot of `ask_turns_per_member_day` (Admin › Settings › Etcetera) before OpenAI or Google is asked, counted by the member's id. A visitor's turn takes two instead: one of `ask_turns_per_visitor_day` (15 a day, counted by a hash of their address) and one of `ask_turns_visitors_day` (500 a day, every visitor together, the most the open door can cost). If the limit itself cannot be read, the turn goes through: an outage never locks Ask. See [Admins](../admins/README.md).
- **Nothing else fails the turn.** A failed tool, config read or model call degrades the answer; a model failure returns the "line dropped" sentence with `ok: true`.

## The model

The chat model is `models_config.memo.model`, stored only (the Models page and its config section left, MESITA-7319; it changes by SQL or a migration); a blank value reads the code default (`DEFAULT_MODELS_CONFIG` in `_shared/core/models-config.ts`). The request embedding uses the embeddings model from the same page. The secret is `OPENAI_KEY`, read only inside Supabase. With no key the answer is the "line dropped" sentence.

## The voice

- **The persona** is `discovery_config.chat.prompt` when it is set; blank, or unreadable, falls back to the one in code (`SYSTEM_PROMPT` in `_shared/discovery/memo-prompt.ts`). It is edited on Admin › Settings › Memo. The default is Memo: the guest's language (masculine in Spanish), warm and direct, plain text, one to three sentences, one question at a time, only places, going out and tables.
- **The rules** (`CHAT_RULES`) always follow the persona, whatever is saved: look it up before saying it, never invent, never say how many stars a place has, name at most 3 places, answer in the language of the last message, call nothing past 50 km near (it says Mesita has no places there yet), ask which place and when before checking any table, and never say a table is booked, changed or cancelled, only that the button on the card sends it.
- **The greeting** is `memo_config.greeting`, read as saved; it has no editor and is blank by default.

The settings reach the turn through `internal-memo-config-get` (internal, service role), which reads the greeting, the prompt and the model in one read of `app_config`. The answer is cached for 30 seconds in a warm isolate; a failed read is never cached.

## Cost per turn

At most 6 chat completions (5 rounds of tools and the answer), 4 Google Text Searches, and one embedding for each search of a kind or quality. A question the thread already answers costs one completion. The database reads are free. The daily limits bound the total per member, per visitor and for all visitors together.
