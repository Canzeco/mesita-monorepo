// Supabase Edge Function — consumer-plan-get
//
// MESITA-3870. Me › Plan: the guest's plan (Free or Pro), this month's
// reservations against its cap, and Pro's price. When a Pro subscription is
// on file it is read back from Stripe first (there is no webhook,
// _shared/consumers/guest-plan.ts), so a renewal or a cancellation shows on open.
//
// Body: { session_id?: string, light?: boolean }
//   session_id  Checkout's return (`?plan=<id>`)
//   light       the reserve form's read (MESITA-4393): skip the Stripe sync
//               unless a session_id is present or the stored Pro needs a
//               refresh (create-reservation's needsRefresh rule). Me › Plan
//               never sends it, so its read is unchanged.
// Response: { ok: true, plan: "free" | "premium", granted: boolean,
//             cap, used, price_cents, currency, paid_until, cancel_at_period_end,
//             cap_lifted?, cap_override?, test_call?, confirmed?: "paid" | "pending" | "failed" }
//   confirmed (MESITA-4915): only with a session_id. `pending` is the guest's
//   own Checkout that can still be paid; `failed` is terminal; left out when
//   Stripe could not be read, so the app keeps the id and asks again.
//   cap / used: the guest's requests allowed and made this calendar month,
//   cancelled, declined and unanswered ones included, test ones not
//   (MESITA-7158). cap is the number on Admin › Settings › Reservations,
//   or their override.
//   cap_lifted / cap_override (MESITA-4393, _shared/reservations/plan-flags.ts) are left
//   out when the settings read fails; the reserve form then fails open.
//   test_call (MESITA-5000): true while Who the agent calls is Test number
//   or Guest's phone. The reserve form adds its Test step only then.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { readPlan } from "../_shared/consumers/plan-read.ts";

serveJson("consumer-plan-get", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const rawSession = bodyRes.body.session_id;
  const sessionId = typeof rawSession === "string" && /^cs_[A-Za-z0-9_]+$/.test(rawSession) ? rawSession : null;
  const light = bodyRes.body.light === true;
  return await readPlan(ctx, { rawSession, sessionId, light });
});
