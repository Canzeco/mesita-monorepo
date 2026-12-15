// Supabase Edge Function — consumer-memo-ask
//
// consumer-memo-ask — Memo, the consumer Chat concierge.
//
// Stateless OpenAI turn (MESITA-1337): the client resends the full thread on
// every message. THE CHAT AGENT SITS ABOVE THE PIPELINES (MESITA-2327,
// MESITA-2339): before the model answers, `_shared/discovery/chat-agent.ts` reads the
// guest's intent once and calls the pipelines it needs — Name for a place
// they name, Area (ready Mesita places around their location) for families or
// "near me", Deep for a qualitative need — and hands the model those places
// as context (`places` on the wire; `related` stays the follow-up chips the
// client renders as strings). It never calls a source itself. Passive:
// nothing here writes. Greeting / prompt / model come from
// internal-memo-config-get (which reads discovery_config.chat).
//
// Members only, through the consumer door: no
// session (or the project key) is a 401 `sign_in`, a broken session a 401
// `session_invalid`, a suspended guest a 403 `suspended`. Each turn takes one
// slot of ask_turns_per_member_day (Admin › Limits) before OpenAI or Google
// is asked: over it, a 429 `limit`.
//
// Body: { query?, history?, latitude?, longitude? }. An empty query is the
// greeting (no slot taken): { ok: true, greeting, answer: "", predictions: [],
// related: [] }. A query of 1 character is 400 `query_too_short`, over 1000
// is 400 `query_too_long`. A turn answers { ok: true, greeting, answer,
// predictions: [], related: [], places: [{ id, slug, name, why }] }.
//
// Secrets: OPENAI_KEY. Never leaves Supabase.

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

  return await askMemo({ env, admin }, body);
});
