// Supabase Edge Function — agent-caller-identify (vendor caller)
//
// Caller = the inbound reservation agent (fleet key a3): anyone phones
// Mesita's one number. THE GATE for every inbound conversation (MESITA-3974):
// who is calling is the caller id the platform fills in
// ({{system__caller_id}}), never what the caller says. One lookup in places
// (their phone or Reservations phone) and guests (consumers.phone):
//
//   { caller_phone, expect? }  →  { kind: "place" | "guest" | "both", place?, guest? }
//
//   place  the place, its notes (MESITA-3955) and its upcoming book; a line
//          a restaurant group shares answers for all its places at once
//          (names joined, each ticket names its place, MESITA-4143)
//   guest  the account holder and their newest reservations
//   both   one number is a place's line AND a guest's account: the agent asks
//          which one they call about
// `expect` (MESITA-4022) lets the graph, not the LLM, pick the lane: the
// workflow calls this twice as two tools with a constant expect —
// inbound_identify_place ("place": 404 unless the number is a place's line)
// and, on that failure, inbound_identify_guest ("guest": 404 unless it is a
// guest's account). Without expect, any match answers 200.
// An unknown number answers 404, so the workflow's failure edge takes the
// unknown lane (the old verify functions answered 200 for an unknown caller,
// so that lane never ran).
//
// expect "call" (MESITA-6305) is a3's very first step, inbound_call_take:
// it identifies nobody, it takes one slot of the caller's daily cap
// (inbound_calls_per_caller_day, _shared/reservations/inbound-cap.ts).
// 200 lets the call on to inbound_identify_place; 429 { kind: "capped",
// say } sends it to the capped step, which says one line and hangs up.
//
// Matching is by the last 10 digits (+52 / +521 / bare compare equal), and a
// place's stored number may carry spaces (placesByCallerLine).
// Replaces eleven-a3-verify-caller and eleven-a4-verify-caller.
// Auth: anon bearer + x-agent-secret.
//
// Deploy: supabase functions deploy agent-caller-identify

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import { phoneTail } from "../_shared/reservations/agent-tools.ts";
import { identifyCaller } from "../_shared/reservations/inbound-caller.ts";
import { takeInboundCall } from "../_shared/reservations/inbound-cap.ts";

serveJson("agent-caller-identify", async (req) => {
  const ctx = await requireAgentRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, env } = ctx;

  const bodyRes = await readJson<{ caller_phone?: unknown; expect?: unknown }>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const expect = body.expect === "place" || body.expect === "guest" ? body.expect : null;
  const tail = phoneTail(body.caller_phone);
  if (body.expect === "call") {
    const answer = await takeInboundCall(admin, env.serviceKey, tail);
    return json(answer.body, answer.status);
  }
  if (tail.length < 10) {
    return json({ ok: false, kind: "unknown", reason: "caller number unavailable" }, 404);
  }

  return await identifyCaller(admin, tail, expect);
});
