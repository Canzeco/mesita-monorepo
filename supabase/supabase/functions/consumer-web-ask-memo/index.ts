// consumer-web-ask-memo — Memo, the consumer Chat concierge.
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
// supabase-edgefunc-get-memo-config (which reads discovery_config.chat).
//
// Members only since MESITA-4246: no session (or the project key) is a 401
// `auth_required`, a broken session a 401 `session_invalid`.
//
// Secrets: OPENAI_KEY. Never leaves Supabase.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { classifyCaller } from "../_shared/core/auth.ts";
import { askMemo, type MemoBody } from "../_shared/discovery/memo-ask.ts";

serveJson("consumer-web-ask-memo", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;
  // Members only (MESITA-4246): every answer is a paid model call, and an
  // anonymous visitor's Ask sends them to Sign.
  const who = await classifyCaller(req, env);
  if (!who.ok) return who.response;
  if (!who.user) {
    return json(
      { ok: false, code: "auth_required", error: "Sign in to use Ask", fix: "/sign?next=/search/chat" },
      401,
    );
  }

  const bodyRes = await readJson<MemoBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  return await askMemo({ env, admin }, body);
});
