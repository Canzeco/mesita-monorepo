// Supabase Edge Function — agent-caller-identify (vendor caller)
//
// Caller = the inbound reservation agent (fleet key a3): a place or a guest
// phones Mesita's one number. THE GATE for every inbound conversation
// (MESITA-3974): who is calling is the caller id the platform fills in
// ({{system__caller_id}}), never what the caller says. One lookup per
// request, picked by `expect`. A place is looked up among the places' saved
// numbers (their phone or Reservations phone):
//
//   { caller_phone, expect: "place" }  →  { kind: "place", place }
//
//   place  the place, its notes (MESITA-3955) and its upcoming book; a line
//          a restaurant group shares answers for all its places at once
//          (names joined, each ticket names its place, MESITA-4143)
// Any other number answers 404 (MESITA-7159): the workflow's failure edge
// asks again with expect "guest".
//
//   { caller_phone, expect: "guest" }  →  { kind: "guest", guest }
//
//   guest  Mesita Line (MESITA-7188): the number is the verified phone of
//          exactly one live account; their first and last name and live
//          tables. No account, or a number on several accounts, answers
//          404 and the workflow takes the step that reads and cancels nothing,
//          and can only book (MESITA-7191)
//          (_shared/reservations/guest-line.ts).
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

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import { phoneTail } from "../_shared/reservations/agent-tools.ts";
import { identifyCaller } from "../_shared/reservations/inbound-caller.ts";
import { identifyGuest } from "../_shared/reservations/guest-line.ts";
import { takeInboundCall } from "../_shared/reservations/inbound-cap.ts";

serveJson("agent-caller-identify", async (req) => {
  const ctx = await requireAgentRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const bodyRes = await readJson<{ caller_phone?: unknown; expect?: unknown }>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const tail = phoneTail(body.caller_phone);
  if (body.expect === "call") {
    const answer = await takeInboundCall(admin, tail);
    return json(answer.body, answer.status);
  }
  if (tail.length < 10) {
    return json({ ok: false, kind: "unknown", reason: "caller number unavailable" }, 404);
  }

  if (body.expect === "guest") return await identifyGuest(admin, tail);
  return await identifyCaller(admin, tail);
});
