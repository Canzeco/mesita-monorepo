// Supabase Edge Function — consumer-share-code-get
//
// MESITA-5060: the signed-in guest's share code, made on first ask. Every
// link the guest shares carries it (?s=<code>) so the opens and the new
// guests it brings can be counted (_shared/social/share-codes.ts).
//
// Body: {}
// Response: { ok: true, code: string }; 500 { ok: false, error } when the
// code cannot be read or made. A signed-in guest only.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { ensureShareCode } from "../_shared/social/share-codes.ts";

serveJson("consumer-share-code-get", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const res = await ensureShareCode(ctx.admin, ctx.user.id);
  if (!res.ok) return json({ ok: false, error: res.error }, 500);
  return json({ ok: true, code: res.code });
});
