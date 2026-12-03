// Supabase Edge Function — consumer-web-cancel-tab
//
// The guest's Cancel on a bill not yet closed (GuestTabView). MESITA-4524:
// `tab_id` is a guest pay attempt (the waiter-led flow): "cancel" and
// "close" end it cancelled (its hold let go first); once the waiter
// confirmed it answers 409 charging. MESITA-5239: the guest-led tab's modes
// (cancel a tab, change how to pay, close a guest payment; pay_tab_change)
// are gone, so a tab id answers 409 verified (every tab left is paid).
//
// Body: { tab_id: uuid, mode: "cancel" | "change" | "close" }
// Response: { ok: true, outcome: cancelled, bill_version: null }
//   400 (a malformed call) · 401 sign_in · 404 not_found ·
//   409 charging | verified | card_pending

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { endAttempt, readAttemptById } from "../_shared/bills/guest-attempt.ts";

serveJson("consumer-web-cancel-tab", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to pay" });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { tab_id: tabId, mode } = bodyRes.body;
  if (!isUuid(tabId)) return json({ ok: false, error: "tab_id must be a tab id" }, 400);
  if (mode !== "cancel" && mode !== "change" && mode !== "close") {
    return json({ ok: false, error: "mode is cancel, change or close" }, 400);
  }

  try {
    const attempt = await readAttemptById(admin, tabId);
    if (attempt && attempt.consumer_id === user.id && !attempt.tab_id) {
      const k = paymentsStripeKey();
      const ended = await endAttempt(admin, k ? stripeClient(k) : null, attempt.id, "cancelled", { consumerId: user.id, source: "consumer-web-cancel-tab" });
      if (ended.ok) return json({ ok: true, outcome: "cancelled", bill_version: null });
      if (ended.code === "charging") return json({ ok: false, code: "charging", error: "The waiter already confirmed. Your card is being charged." }, 409);
      if (ended.code === "already_final") return json({ ok: false, code: "verified", error: "This bill is already paid." }, 409);
      if (ended.code === "pending") return json({ ok: false, code: "card_pending", error: "Your bank is still answering. Try again in a moment." }, 409);
      return json({ ok: false, code: "not_found", error: "This bill is gone" }, 404);
    }
    // MESITA-5239: the guest-led tab (cancel, change how to pay, close an
    // unsigned guest payment) left with pay_tab_change. Every tab left is
    // paid, so one of this guest's tabs reads as paid; anything else is gone.
    const { data: tab, error } = await admin.from("pay_tabs").select("id").eq("id", tabId).eq("consumer_id", user.id).maybeSingle();
    if (error) throw new Error(`pay_tabs: ${error.message}`);
    if (tab) return json({ ok: false, code: "verified", error: "This bill is already paid." }, 409);
    return json({ ok: false, code: "not_found", error: "This bill is gone" }, 404);
  } catch (err) {
    return failWithRequestId("consumer-web-cancel-tab", "Couldn't cancel. Try again.", err);
  }
});
