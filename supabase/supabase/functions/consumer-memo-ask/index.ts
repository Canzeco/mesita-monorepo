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
// A guest, or a visitor with no account (the guest web, MESITA-7170): no
// session (or the project key) is a visitor, a broken session a 401
// `session_invalid`, a suspended guest a 403 `suspended`. A visitor gets the
// tools that look places up and no other, and `proposal` is always null. Each
// turn takes a slot before OpenAI or Google is asked: a guest's of
// ask_turns_per_member_day; a visitor's of ask_turns_per_visitor_day (their
// address, hashed) and of ask_turns_visitors_day (all of them together).
// Over one, a 429 `limit` (Admin › Etcetera).
//
// Body: { query?, history?, latitude?, longitude?, seen?: place ids }. An empty query is the
// greeting (no slot taken): { ok: true, greeting, answer: "", predictions: [],
// related: [] }. A query of 1 character is 400 `query_too_short`, over 1000
// is 400 `query_too_long`. A turn answers { ok: true, greeting, answer,
// predictions: [], related: [], places: [{ id, slug, name, address, photo,
// kind, hours, timezone, takes_reservations }], proposal: null | { kind: "book" | "change" |
// "cancel", … } } (ChatProposal).
//
// Secrets: OPENAI_KEY and the Google Places key. Never leaves Supabase.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { consumerOrAnonymousRequest } from "../_shared/core/request.ts";
import { callerLimitSubject } from "../_shared/core/limits.ts";
import { askMemo, askTurnRefusal, askVisitorRefusal, type MemoBody } from "../_shared/discovery/memo-ask.ts";

serveJson("consumer-memo-ask", async (req) => {
  const ctx = await consumerOrAnonymousRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin, user } = ctx;

  const bodyRes = await readJson<MemoBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  // Every answer is a paid model call.
  const refused = user
    ? await askTurnRefusal(admin, user.id, body)
    : await askVisitorRefusal(admin, await callerLimitSubject(req, env, null), body);
  if (refused) return refused;

  return await askMemo({ env, admin, user }, body);
});
