// Staff's Pay button (MESITA-7133): the two presses of Admin › Payouts, after
// the door let a super admin in.
//
//   payPayouts     admin-payouts-pay: one or several rows, paid one by one.
//                  Each row has its own request id and its own answer, and one
//                  that fails never stops or hides the rest. The amount is
//                  the rows' own (payRefund, payCommissions); what the admin
//                  confirmed only has to match it.
//   cancelFailed   admin-payout-cancel: takes back a payout that failed, so
//                  what it paid can be paid again.
//
// Who pressed is on the payout (payouts.pressed_by), and every press, refused
// ones too, is a row of admin_operator_events, the log of what admins do.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagOn } from "../core/flags.ts";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { type CommissionPayoutDeps, payCommissions } from "../partners/commission-payout.ts";
import { type PayoutDeps } from "../payouts/payee.ts";
import { cancelPayout, type PayoutResult, readPayout } from "../payouts/payout.ts";
import { recordAdminOperatorEvent } from "../places/admin-operator-events.ts";
import { isUuid } from "../places/place-id.ts";
import { payRefund } from "../refunds/pay-refund.ts";
import type { PayoutsPage } from "./payouts-list.ts";

/** The most rows one request pays: each is several calls to Stripe. */
export const MAX_ROWS = 10;

type Press = { request_id: string; expected_cents: number; refund_id?: string; consumer_id?: string; currency?: string };

export type PressResult = {
  request_id: string;
  ok: boolean;
  /** Why nothing new was sent: the shared functions' code, or `failed`:
   *  Mesita broke, so press again with the same request_id. */
  code: string | null;
  /** What was sent; with `changed`, what it is now. */
  amount_cents: number | null;
  payout_id: string | null;
  /** Stripe's reason, when it refused. */
  failure_code: string | null;
  /** With `bank_changed`, the day it can be paid. */
  payable_at: string | null;
};

const OFF = { ok: false, code: "not_available", error: "Payouts are not open yet." };
const bad = (error: string) => json({ ok: false, code: "bad_request", error }, 400);

/** The rows of a press, or null when one is not a row of that page. Pure. */
export function readPresses(page: PayoutsPage, raw: unknown): Press[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ROWS) return null;
  const out: Press[] = [];
  for (const r of raw as Array<Record<string, unknown> | null>) {
    if (!r || !isUuid(r.request_id) || !Number.isSafeInteger(r.expected_cents) || (r.expected_cents as number) <= 0) return null;
    const base = { request_id: r.request_id, expected_cents: r.expected_cents as number };
    if (page === "refunds") {
      if (!isUuid(r.refund_id)) return null;
      out.push({ ...base, refund_id: r.refund_id });
    } else {
      if (!isUuid(r.consumer_id) || typeof r.currency !== "string" || !/^[a-z]{3}$/.test(r.currency)) return null;
      out.push({ ...base, consumer_id: r.consumer_id, currency: r.currency });
    }
  }
  return new Set(out.map((r) => r.request_id)).size === out.length ? out : null;
}

function resultOf(request_id: string, r: PayoutResult): PressResult {
  return {
    request_id,
    ok: r.ok,
    code: r.ok ? null : r.code,
    amount_cents: r.ok ? r.payout.amount_cents : r.amount_cents ?? r.payout?.amount_cents ?? null,
    payout_id: r.payout?.id ?? null,
    failure_code: r.payout?.failure_code ?? null,
    payable_at: r.ok ? null : r.payable_at ?? null,
  };
}

/** admin-payouts-pay's whole answer, after its door. */
export async function payPayouts(deps: CommissionPayoutDeps, adminId: string, body: Record<string, unknown>): Promise<Response> {
  const page = body.page;
  if (page !== "refunds" && page !== "referrals") return bad("page must be refunds or referrals");
  const presses = readPresses(page, body.rows);
  if (!presses) return bad(`rows must be 1 to ${MAX_ROWS} rows of this page, each with its own request_id and expected_cents`);
  if (!(await flagOn(deps.admin, "global_payouts"))) return json(OFF, 404);

  const results: PressResult[] = [];
  for (const { request_id, expected_cents, refund_id, consumer_id, currency } of presses) {
    let result: PressResult;
    try {
      const answer = refund_id
        ? await payRefund(deps, { request_id, refund_id, expected_cents, pressed_by: adminId })
        : await payCommissions(deps, { request_id, consumer_id: consumer_id!, currency: currency!, expected_cents, pressed_by: adminId });
      result = resultOf(request_id, answer);
    } catch (err) {
      console.error("[admin-payouts-pay]", JSON.stringify({ request_id, refund_id, consumer_id, error: errorMessage(err) }));
      result = { request_id, ok: false, code: "failed", amount_cents: null, payout_id: null, failure_code: null, payable_at: null };
    }
    results.push(result);
    await record(deps.admin, adminId, "admin-payouts-pay", result.ok, {
      action: "payout_pay",
      page,
      request_id,
      expected_cents,
      ...(refund_id ? { refund_id } : { consumer_id, currency }),
      payout_id: result.payout_id,
      code: result.code,
    });
  }
  return json({ ok: true, results });
}

/** admin-payout-cancel's whole answer, after its door. Only one that failed:
 *  one on its way or paid is never touched. */
export async function cancelFailed(deps: PayoutDeps, adminId: string, body: Record<string, unknown>): Promise<Response> {
  const id = body.payout_id;
  if (!isUuid(id)) return bad("payout_id must be a payout's id");
  if (!(await flagOn(deps.admin, "global_payouts"))) return json(OFF, 404);
  const row = await readPayout(deps.admin, id);
  if (!row || row.livemode !== deps.livemode) return json({ ok: false, code: "not_found", error: "No payout has that id." }, 404);
  if (row.status === "canceled") return json({ ok: true, already: true });
  if (row.status !== "needs_staff" && row.status !== "needs_bank") {
    return json({ ok: false, code: "not_failed", error: "Only a payout that failed can be canceled." }, 409);
  }
  const answer = await cancelPayout(deps, id);
  await record(deps.admin, adminId, "admin-payout-cancel", answer.ok, { action: "payout_cancel", payout_id: id, code: answer.ok ? null : answer.code });
  if (answer.ok) return json({ ok: true, already: false });
  return json({ ok: false, code: answer.code, error: "Stripe did not cancel it. Reload, and look at where it stands." }, 409);
}

async function record(admin: SupabaseClient, adminId: string, source: string, ok: boolean, detail: Record<string, unknown>): Promise<void> {
  console.log(`[${source}]`, JSON.stringify({ ...detail, by: adminId }));
  await recordAdminOperatorEvent(admin, { verb: "edit", outcome: ok ? "succeeded" : "failed", actorUserId: adminId, source, detail });
}
