// admin-web-save-cashback-defaults — the one door onto THE PACKAGE (MESITA-5134,
// Pato, 2026-11-28: "only one package fits all"): the five numbers every
// place gives, saved for all places at once in the cashback_defaults row
// (MESITA-4700). No place tunes anything; its own columns are parked.
//
// The numbers: cashback (returning_bps) and the four voucher bonuses
// (welcome_bonus_bps, small_bonus_bps, medium_bonus_bps, big_bonus_bps), in
// basis points. Each is optional (absent keeps the saved one); the whole
// package must keep the credits agreement's ceilings and the ladder (each
// bonus 0..+50 %, cashback 1..10 % and below Small's bonus, Welcome ≥ Small,
// Small ≤ Medium ≤ Big), the same rules as the row's CHECKs. Welcome's
// cashback and the VIP lines are written 0; a non-zero VIP rate is refused;
// an older console's welcome_bps or cap_cents is ignored.
//
// Every save writes the old and the new row, who and when to
// cashback_defaults_history (an AFTER UPDATE trigger, so the save and its
// history row are one statement): the undo. A change applies to vouchers
// bought and bills confirmed after it; credit already held stays as it was.
//
// Body: { returning_bps?, welcome_bonus_bps?, small_bonus_bps?, medium_bonus_bps?, big_bonus_bps?,
//         preview_order? }  (MESITA-5158: the four voucher keys once each; absent keeps the saved order)
// Response: { ok: true, cashback_defaults }
//   400 { code: invalid_package, error } (the sentence names the rule, shown as is)
//   500 { code: internal, request_id }
// Super-admins only.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/http.ts";
import { requireAdminRequest } from "../_shared/request.ts";
import {
  CASHBACK_RATE_COLUMNS,
  packageUpsertRow,
  readCashbackDefaults,
  readCashbackInput,
  readPreviewOrderInput,
} from "../_shared/cashback.ts";
import { errorMessage } from "../_shared/errors.ts";

function internal(where: string, err: unknown): Response {
  const requestId = crypto.randomUUID();
  console.error("[admin-web-save-cashback-defaults] internal", JSON.stringify({ request_id: requestId, where, error: errorMessage(err) }));
  return json({
    ok: false,
    code: "internal",
    request_id: requestId,
    error: `Something went wrong. Try again; if it repeats, send Mesita this code: ${requestId}.`,
  }, 500);
}

serveJson("admin-web-save-cashback-defaults", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  let saved;
  try {
    saved = await readCashbackDefaults(ctx.admin);
  } catch (err) {
    return internal("read", err);
  }
  const input = readCashbackInput(bodyRes.body, saved);
  if (!input.ok) return json({ ok: false, code: input.code, error: input.error }, 400);
  // MESITA-5158: the Prepay preview's order; absent keeps the saved one.
  const order = readPreviewOrderInput(bodyRes.body);
  if (!order.ok) return json({ ok: false, code: order.code, error: order.error }, 400);
  const by = ctx.user.email ?? ctx.user.id;
  const { data, error } = await ctx.admin
    .from("cashback_defaults")
    .upsert(packageUpsertRow(input.rates, order.order, by, new Date().toISOString()), { onConflict: "id" })
    .select(`${CASHBACK_RATE_COLUMNS}, preview_order`)
    .single();
  if (error) {
    // A CHECK the validator missed still answers the owner's words.
    if (error.code === "23514" && error.message.includes("preview_order")) {
      return json({ ok: false, code: "invalid_preview_order", error: "The order must list Welcome, Medium, Small and Big once each." }, 400);
    }
    if (error.code === "23514") {
      return json({ ok: false, code: "invalid_package", error: "These numbers break the package's ceilings or ladder." }, 400);
    }
    return internal("cashback_defaults", error.message);
  }
  console.log("[admin-web-save-cashback-defaults]", JSON.stringify({ ...input.rates, preview_order: order.order, by }));
  return json({ ok: true, cashback_defaults: data });
});
