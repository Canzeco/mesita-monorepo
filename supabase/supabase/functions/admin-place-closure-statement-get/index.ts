// Supabase Edge Function — admin-place-closure-statement-get
//
// MESITA-5579 (Genesis A5, build task 2): what a place owes Mesita on
// closure, at face value, guest by guest, in this server's Stripe mode.
// owed_cents is the settled ledger (every entry plus open gifts);
// in_flight_cents, purchases still being paid, is shown apart and is not
// owed; owed_cents + in_flight_cents = outstanding_cents, the outstanding
// Credit shows (wallet_place_outstanding). Readable before closing. No money
// moves and nothing is collected. Read-only.
//
// Body:     { place_id }
// Response: { ok: true, place_id, place_name, currency, livemode, closed_at,
//             closed_by, closed_note, owed_cents, in_flight_cents,
//             outstanding_cents, guests: [{ consumer_id, first_name,
//             last_name, code, balance_cents, ledger_cents, open_gift_cents }] }
// Errors:   bad_request 400 · not_found 404
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { readClosureStatement } from "../_shared/business/place-closure.ts";

serveJson("admin-place-closure-statement-get", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await readClosureStatement(ctx.admin, bodyRes.body.place_id, paymentsLivemode());
});
