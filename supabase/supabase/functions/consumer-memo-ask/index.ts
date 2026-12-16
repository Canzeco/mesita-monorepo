// Supabase Edge Function — consumer-memo-ask
//
// consumer-memo-ask — Memo, the consumer Chat concierge.
//
// Stateless OpenAI turn (MESITA-1337): the client resends the thread on every
// message. The model answers with the chat's tools (MESITA-7163,
// `_shared/discovery/chat-tools.ts`): it finds places and areas, reads a
// place's public facts, checks a time, lists the guest's own reservations and
// PROPOSES a table, a change or a cancellation. Nothing here writes: a
// proposal is a card, and the guest's tap on it calls
// consumer-reservation-create, -update or -cancel. Prompt and model come from
// internal-memo-config-get (which reads discovery_config.chat).
//
// Members only, through the consumer door: no
// session (or the project key) is a 401 `sign_in`, a broken session a 401
// `session_invalid`, a suspended guest a 403 `suspended`. Each turn takes one
// slot of ask_turns_per_member_day (Admin › Limits) before OpenAI or Google
// is asked: over it, a 429 `limit`.
//
// Body: { query?, history?, latitude?, longitude?, seen?: place ids }. An empty query is the
// greeting (no slot taken): { ok: true, greeting, answer: "", predictions: [],
// related: [] }. A query of 1 character is 400 `query_too_short`, over 1000
// is 400 `query_too_long`. A turn answers { ok: true, greeting, answer,
// predictions: [], related: [], places: [{ id, slug, name, address, photo,
// takes_reservations }], proposal: null | { kind: "book" | "change" |
// "cancel", … } } (ChatProposal).
//
// Secrets: OPENAI_KEY and the Google Places key. Never leaves Supabase.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { askMemo, askTurnRefusal, type MemoBody } from "../_shared/discovery/memo-ask.ts";

serveJson("consumer-memo-ask", async (req) => {
  // Members only (MESITA-4246): every answer is a paid model call.
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to use Ask" });
  if (ctx instanceof Response) return ctx;
  const { env, admin, user } = ctx;

  const bodyRes = await readJson<MemoBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  const refused = await askTurnRefusal(admin, user.id, body);
  if (refused) return refused;

  return await askMemo({ env, admin, user }, body);
});
