// Supabase Edge Function — consumer-push-register
//
// The signed-in guest's own install. Body: { install_id, token, locale?, app? }
// `app` is which app registered it (MESITA-6834): "business" for Mesita
// Business, else "consumer". Guest pushes go to consumer installs, a place
// team's pushes to business installs.
// `locale` is the phone's language (MESITA-5826): stored as en or
// es-MX (Portuguese as en), or null when it has no catalog; a push to
// this device reads in it when the guest saved no language of their own.
// A guest id in the body is ignored. An empty token, or an install_id that is
// empty or over 80 characters, writes no row and still answers { ok: true }.
// The test guest's token is not stored. A token over 200 characters is a 400,
// not a silent drop; a guest keeps their newest 10 installs (MESITA-6159).
// Once the token is saved, the guest's recent notifications that were
// never pushed are offered to it, behind their switches, after the answer
// (MESITA-5621, MESITA-5723: _shared/notifications/push.ts): reservation
// rows, credit rows (MESITA-5757: _shared/wallet/credit-push.ts), paid
// bills (MESITA-5809: _shared/bills/bill-paid-push.ts) and Premier renewal
// reminders (MESITA-6471: _shared/premier/renewal-reminder.ts), failed
// renewals and their end (MESITA-6472) and the owner's take-over offer
// (MESITA-6479: _shared/premier/subscription-notices.ts) and ended bids
// (_shared/wallet/bid-guest-push.ts). A Business install gets no catch-up.
// Answer: { ok: true }; 500 { ok: false, error: "unavailable" } when the save
// fails.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { runInBackground } from "../_shared/core/background.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { capPushInstalls, pushAppOf, savePushToken } from "../_shared/consumers/push-tokens.ts";
import { offerUnsentPushes } from "../_shared/notifications/push.ts";
import { reservationCatchUp } from "../_shared/reservations/push.ts";
import { bonusReadyCatchUp, creditArrivedCatchUp } from "../_shared/wallet/credit-push.ts";
import { billPaidCatchUp } from "../_shared/bills/bill-paid-push.ts";
import { bidEndedCatchUp } from "../_shared/wallet/bid-guest-push.ts";
import { commerceEndedCatchUp, creditLockedCatchUp, guarantorDebtCatchUp } from "../_shared/business/commerce-notices.ts";
import { refundCatchUps } from "../_shared/refunds/refund-notices.ts";
import { premierRenewalCatchUp } from "../_shared/premier/renewal-reminder.ts";
import { premierEndedCatchUp, premierRenewalFailedCatchUp, premierTakeOverCatchUp } from "../_shared/premier/subscription-notices.ts";

function text(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= max ? trimmed : "";
}

serveJson("consumer-push-register", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user, testGuest } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const installId = text(bodyRes.body.install_id, 80);
  const token = text(bodyRes.body.token, 200);
  const rawToken = bodyRes.body.token;
  if (typeof rawToken === "string" && rawToken.trim().length > 200) {
    return json({ ok: false, error: "token must be at most 200 characters" }, 400);
  }
  if (!installId || !token || testGuest) return json({ ok: true });
  const app = pushAppOf(bodyRes.body.app);
  const { error } = await savePushToken(admin, user.id, installId, token, bodyRes.body.locale, app);
  if (error) return json({ ok: false, error: "unavailable" }, 500);
  const capped = await capPushInstalls(admin, user.id);
  if (capped.error) console.error("[consumer-push-register] install_cap", capped.error.message);
  // Guest notices only reach Mesita (MESITA-6834): a Business install has
  // no guest catch-up.
  if (app === "business") return json({ ok: true });
  // Reservations and credits (MESITA-5757) in one catch-up, oldest first.
  runInBackground(offerUnsentPushes(admin, user.id, [
    reservationCatchUp,
    creditArrivedCatchUp,
    bonusReadyCatchUp,
    billPaidCatchUp,
    premierRenewalCatchUp,
    premierRenewalFailedCatchUp,
    premierEndedCatchUp,
    premierTakeOverCatchUp,
    bidEndedCatchUp,
    creditLockedCatchUp,
    commerceEndedCatchUp,
    guarantorDebtCatchUp,
    ...refundCatchUps,
  ]));
  return json({ ok: true });
});
