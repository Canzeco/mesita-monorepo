// Supabase Edge Function — agent-guest-reservation-cancel (vendor caller)
//
// Caller = Inbound from Any (fleet key a3), its guest lane (Mesita Line,
// MESITA-7188): the guest said yes to cancelling one of their own tables.
// Through the guest's cancel door (cancelAsGuest): a confirmed table owes the
// place a notice, which Outbound to Place (a1) gives.
//
//   { caller_phone, reference_code, reason? }
//   → { cancelled, reference_code, place_notified }
//   404 not_found — not one of this caller's tables (another account's reads
//   the same) · a refusal from cancelRefusalReply, with its `say`
//
// The guest is re-derived from the caller id. Auth: anon bearer +
// x-agent-secret.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import { phoneTail } from "../_shared/reservations/agent-tools.ts";
import { cancelForGuest } from "../_shared/reservations/guest-line.ts";

serveJson("agent-guest-reservation-cancel", async (req) => {
  const ctx = await requireAgentRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<{ caller_phone?: unknown; reference_code?: unknown; reason?: unknown }>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const b = bodyRes.body;
  return await cancelForGuest(ctx.env, ctx.admin, phoneTail(b.caller_phone), b.reference_code, b.reason);
});
