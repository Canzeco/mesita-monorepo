// Supabase Edge Function — admin-web-get-call-cost
//
// Configurations › Reservations › Call cost (MESITA-4043, Pato: "a section
// calculating how much a one minute call of eleven labs reservation costs on
// average"). Super-admin only, read-only: it reads what ElevenLabs already
// billed and never places a call. The ElevenLabs key stays here.
//
//   calls    the reservation agents' conversations of the last `days`
//            (agents_config.agents.<key>.id), by ElevenLabs' list API, which
//            carries each call's `cost` in credits and its length
//   plan     /v1/user/subscription: USD per credit = invoice ÷ credit limit,
//            else the tier's list price
//   answer   Σ credits ÷ Σ minutes, × USD per credit (call-cost-math.ts)
//   pesos    USD → MXN, the ECB rate through _shared/business/fx.ts (MESITA-5409, one
//            rate source with credit lines), so the card reads in pesos
//            (MESITA-4235, Pato: "use pesos not only eleven labs credits");
//            null when the rate cannot be read
//
// ElevenLabs only: the Twilio phone line bills apart.
//
// Body: { days?: 7 | 30 | 90 }  (30 by default)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { resolveElevenLabsKey } from "../_shared/integrations/elevenlabs/elevenlabs.ts";
import { readCallCost } from "../_shared/reservations/call-cost.ts";

serveJson("admin-web-get-call-cost", async (req) => {
  const ctx = await requireAdminRequest(req, "Only admins can read call costs.");
  if (ctx instanceof Response) return ctx;

  const key = await resolveElevenLabsKey();
  if (!key) return json({ ok: false, error: "ELEVENLABS_KEY is not set on the Edge Functions" }, 500);

  const body = await readJsonOr<{ days?: unknown }>(req, {});
  const days = typeof body.days === "number" && [7, 30, 90].includes(body.days) ? body.days : 30;

  return readCallCost(ctx.admin, key, days);
});
