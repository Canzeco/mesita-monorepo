// Supabase Edge Function — consumer-plan-get
//
// The guest's month of reservations, for Reserve and Me › Reservations ›
// Limits. Named after the paid plan it once read (Mesita One, out of the
// product: docs/future/mesita-one.md); installed phones call this name.
//
// Body: ignored (older phones send `light` and `session_id`).
// Response: { ok: true, cap, used, cap_lifted?, cap_override?, test_call? }
//   cap / used: the guest's requests allowed and made this calendar month,
//   cancelled, declined and unanswered ones included, test ones not
//   (MESITA-7158). cap is the number on Admin › Settings › Reservations,
//   or their override.
//   cap_lifted / cap_override / test_call (_shared/reservations/plan-flags.ts)
//   are left out when the settings read fails; the reserve form then fails open.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { readPlan } from "../_shared/consumers/plan-read.ts";

serveJson("consumer-plan-get", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  return await readPlan(ctx);
});
