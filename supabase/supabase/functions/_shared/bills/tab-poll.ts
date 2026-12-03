// The guest's poll of one tab or pay attempt: moves the ticket on, reissues
// its QR on ask, and reads its parts, credit, Back and prepay tip
// (consumer-web-get-tab, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { readSettings } from "../business/payments.ts";
import { moneyState } from "../wallet/money-state.ts";
import { readVoucherPlace } from "../wallet/wallet.ts";
import { readPlaceBalance, voucherOffer } from "../wallet/vouchers.ts";
import { prepayTip } from "./prepay-tip.ts";
import { callTabRpc, guestTabView, hashTabToken, mintTabToken, readTabById, readTabParts, tabUrl } from "./tab.ts";
import { paymentsStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { attemptAsTab, attemptParts, endAttempt, phaseOf, pollPlacingHold, readAttemptById, readAttemptPayment } from "./guest-attempt.ts";

/** One poll of `tabId` (a tab or an attempt) by `user`; throws on a failed read. */
export async function pollGuestTab(
  admin: SupabaseClient,
  user: { id: string },
  input: { tabId: string; remint: boolean },
): Promise<Response> {
  const { tabId } = input;
  const key = paymentsStripeKey();
  const stripe = key ? stripeClient(key) : null;
  const nowMs = Date.now();
  let tab = await readTabById(admin, tabId);
  // MESITA-4524: a ticket not yet closed is an attempt.
  let attemptReminted: { token: string; qr_url: string } | null = null;
  let attemptView: { parts: Awaited<ReturnType<typeof readTabParts>> } | null = null;
  if (!tab) {
    let a = await readAttemptById(admin, tabId);
    if (!a || a.consumer_id !== user.id) {
      return json({ ok: false, code: "not_found", error: "This tab is gone" }, 404);
    }
    if (stripe) await pollPlacingHold(admin, stripe, a, await readAttemptPayment(admin, a));
    a = (await readAttemptById(admin, a.id)) ?? a;
    const phase = phaseOf(a);
    if ((phase === "live" || phase === "placing_hold") && Date.parse(a.expires_at) <= nowMs) {
      await endAttempt(admin, stripe, a.id, phase === "live" ? "expired" : "cancelled", { consumerId: user.id, source: "consumer-web-get-tab" });
      a = (await readAttemptById(admin, a.id)) ?? a;
    }
    if (a.status === "closed" && a.tab_id) {
      tab = await readTabById(admin, a.tab_id);
    }
    if (!tab) {
      if (input.remint && (a.status === "opening" || a.status === "due")) {
        const token = mintTabToken();
        const r = await callTabRpc(admin, "pay_guest_reissue_token", { p_attempt_id: a.id, p_consumer_id: user.id, p_token_hash: await hashTabToken(token) });
        if (r.ok === true) attemptReminted = { token, qr_url: tabUrl(token) };
        console.log("[consumer-web-get-tab]", JSON.stringify({ outcome: r.ok === true ? "reissued" : r.code, attempt_id: a.id }));
      }
      tab = attemptAsTab(a);
      attemptView = { parts: attemptParts(a, await readAttemptPayment(admin, a)) };
    }
  }
  if (!tab || tab.consumer_id !== user.id) {
    return json({ ok: false, code: "not_found", error: "This tab is gone" }, 404);
  }

  const tabNow = tab;
  const parts = attemptView ? attemptView.parts : await readTabParts(admin, tab.id);

  let reminted: { token: string; qr_url: string } | null = attemptReminted;
  if (!attemptView && input.remint) {
    const token = mintTabToken();
    const r = await callTabRpc(admin, "pay_tab_guest_remint", {
      p_tab_id: tabNow.id,
      p_consumer_id: user.id,
      p_token_hash: await hashTabToken(token),
    });
    if (r.ok === true) reminted = { token, qr_url: tabUrl(token) };
    console.log("[consumer-web-get-tab]", JSON.stringify({ outcome: r.ok === true ? "reminted" : r.code, tab_id: tabNow.id }));
  }

  const [settings, placeRes, balance, backRes] = await Promise.all([
    readSettings(admin, tab.place_id),
    readVoucherPlace(admin, tab.place_id),
    readPlaceBalance(admin, user.id, tab.place_id, tab.currency, tab.livemode),
    // MESITA-4747: the Back this bill earned (pay_tab_grant_cashback writes
    // it at the payment, Available one hour later). Only a paid bill has one.
    !attemptView && tabNow.status === "paid"
      ? admin
        .from("wallet_entries")
        .select("amount_cents, currency, available_at")
        .eq("consumer_id", user.id)
        .eq("tab_id", tabNow.id)
        .eq("kind", "cashback")
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (backRes.error) throw new Error(`wallet_entries: ${backRes.error.message}`);
  if (!placeRes.ok) throw new Error(placeRes.error);
  // Cash Payments (MESITA-3589).
  const cashMoney = moneyState(settings, null, null);

  const back = backOf((backRes.data ?? []) as BackLine[], nowMs);
  // Paid: the screen stops polling, so this runs about once a receipt.
  let tip: ReturnType<typeof prepayTip> = null;
  if (!attemptView && tabNow.status === "paid" && placeRes.place) {
    try {
      const offer = await voucherOffer(admin, placeRes.place, user.id, tabNow.livemode);
      tip = offer.currency === tabNow.currency
        ? prepayTip(
          tabNow.cash_bill_cents,
          back?.amount_cents ?? 0,
          offer.sell.map((k) => ({ voucher: k, price_cents: offer.catalog[k].price_cents, credit_cents: offer.catalog[k].credit_cents })),
        )
        : null;
    } catch (err) {
      console.error("[consumer-web-get-tab] prepay_tip", err instanceof Error ? err.message : err);
    }
  }

  return json({
    ok: true,
    tab: guestTabView(tabNow, parts, {
      placeName: placeRes.place?.name ?? null,
      spendableCents: Math.max(balance?.spendable_cents ?? 0, 0),
      // A billed tab was billed with the place code, so it is set.
      cashOk: cashMoney.cash,
      nowMs,
    }),
    back,
    prepay_tip: tip,
    ...(reminted ?? {}),
    server_now: new Date(nowMs).toISOString(),
  });
}

type BackLine = { amount_cents: number; currency: string | null; available_at: string | null };

/** The bill's Back, its lines summed; it lands when the last line does. */
function backOf(lines: BackLine[], nowMs: number) {
  const cents = lines.reduce((n, l) => n + (l.amount_cents > 0 ? l.amount_cents : 0), 0);
  if (cents <= 0) return null;
  const at = lines.map((l) => l.available_at).filter((x): x is string => !!x).sort().at(-1) ?? null;
  return {
    amount_cents: cents,
    currency: (lines[0]?.currency ?? "mxn").toLowerCase(),
    available_at: at,
    pending: at != null && Date.parse(at) > nowMs,
  };
}
