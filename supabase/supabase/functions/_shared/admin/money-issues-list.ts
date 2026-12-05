// Admin › Money issues' list (MESITA-5413), served by admin-money-issues-list
// (moved out of its index.ts, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { errorMessage } from "../core/errors.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { findingState, STUCK_MS } from "./money-issues.ts";
import { readPlaces } from "../places/place-read.ts";

const LIMIT = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

const PURCHASE_FIELDS =
  "id, consumer_id, place_id, amount_cents, bonus_cents, refunded_cents, uncovered_cents, currency, status, voucher, stripe_payment_intent_id, stripe_error, settle_tries, dispute_status, paid_at, created_at";
const PAYMENT_FIELDS =
  "id, consumer_id, place_id, amount_cents, credit_cents, card_cents, tip_cents, refunded_cents, uncovered_cents, currency, status, stripe_payment_intent_id, stripe_error, settle_tries, paid_at, created_at";

function issueFilter(nowMs: number): string {
  const stuckBefore = new Date(nowMs - STUCK_MS).toISOString();
  const failedSince = new Date(nowMs - 30 * DAY_MS).toISOString();
  return [
    "status.eq.needs_review",
    `and(status.in.(opening,open),created_at.lt.${stuckBefore})`,
    // A guest's cancel is written only after Stripe answered canceled
    // (voucher-purchase.ts cancelPurchase): no money moved, not an issue
    // (MESITA-5419).
    `and(status.eq.failed,stripe_payment_intent_id.not.is.null,created_at.gte.${failedSince},or(stripe_error.is.null,stripe_error.neq.guest_cancelled))`,
  ].join(",");
}

async function names(admin: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 500) {
    const { data, error } = await readPlaces(admin, "id, name").in("id", unique.slice(i, i + 500));
    if (error) throw new Error(`profiles: ${error.message}`);
    for (const r of (data ?? []) as { id: string; name: string | null }[]) out.set(r.id, r.name ?? r.id);
  }
  return out;
}

async function resolvedIds(admin: SupabaseClient, kind: string, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { data, error } = await admin.from("wallet_money_issue_resolutions").select("subject_id").eq("subject_kind", kind).in("subject_id", ids);
  if (error) throw new Error(`resolutions: ${error.message}`);
  return new Set(((data ?? []) as { subject_id: string }[]).map((r) => r.subject_id));
}

/** A finding's amounts are minor units with no currency of their own
 *  (purchase_credit_sum, refund_over_charge): the card reads them in the
 *  currency of the purchase or payment the finding is about (MESITA-5706). */
async function subjectCurrencies(admin: SupabaseClient, table: "wallet_purchases" | "wallet_payments", ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 500) {
    const { data, error } = await admin.from(table).select("id, currency").in("id", unique.slice(i, i + 500));
    if (error) throw new Error(`${table} currency: ${error.message}`);
    for (const r of (data ?? []) as { id: string; currency: string | null }[]) if (r.currency) out.set(r.id, r.currency);
  }
  return out;
}

export async function listMoneyIssues(admin: SupabaseClient): Promise<Response> {
  const livemode = paymentsLivemode();
  const nowMs = Date.now();
  try {
    const [pRes, wRes, fRes, rRes] = await Promise.all([
      admin.from("wallet_purchases").select(PURCHASE_FIELDS).eq("livemode", livemode).or(issueFilter(nowMs))
        .order("created_at", { ascending: false }).limit(LIMIT),
      admin.from("wallet_payments").select(PAYMENT_FIELDS).eq("livemode", livemode).or(issueFilter(nowMs))
        .order("created_at", { ascending: false }).limit(LIMIT),
      admin.from("wallet_reconcile_findings").select("id, check_key, subject_kind, subject_id, detail, first_seen_at, last_seen_at")
        .gte("last_seen_at", new Date(nowMs - 30 * DAY_MS).toISOString()).order("last_seen_at", { ascending: false }).limit(LIMIT),
      admin.from("wallet_reconcile_runs").select("check_key, ran_at, ok, found, error")
        .order("ran_at", { ascending: false }).limit(100),
    ]);
    for (const [label, r] of [["purchases", pRes], ["payments", wRes], ["findings", fRes], ["runs", rRes]] as const) {
      if (r.error) throw new Error(`${label}: ${r.error.message}`);
    }
    type Row = Record<string, unknown> & { id: string; place_id: string };
    const purchases = (pRes.data ?? []) as Row[];
    const payments = (wRes.data ?? []) as Row[];
    const findings = (fRes.data ?? []) as unknown as { id: string; check_key: string; subject_kind: string; subject_id: string; last_seen_at: string }[];
    const runs = (rRes.data ?? []) as { check_key: string; ran_at: string; ok: boolean; found: number; error: string | null }[];

    const subjects = (kind: string) => findings.filter((f) => f.subject_kind === kind).map((f) => f.subject_id);
    const [doneP, doneW, doneF, placeNames, purchaseCur, paymentCur] = await Promise.all([
      resolvedIds(admin, "purchase", purchases.map((r) => r.id)),
      resolvedIds(admin, "payment", payments.map((r) => r.id)),
      resolvedIds(admin, "finding", findings.map((r) => r.id)),
      names(admin, [...purchases, ...payments].map((r) => r.place_id)),
      subjectCurrencies(admin, "wallet_purchases", subjects("purchase")),
      subjectCurrencies(admin, "wallet_payments", subjects("payment")),
    ]);
    const currencyOf = (f: (typeof findings)[number]) =>
      (f.subject_kind === "purchase" ? purchaseCur : f.subject_kind === "payment" ? paymentCur : null)?.get(f.subject_id) ?? null;

    const latest = new Map<string, (typeof runs)[number]>();
    const lastOk = new Map<string, string>();
    for (const r of runs) {
      if (!latest.has(r.check_key)) latest.set(r.check_key, r);
      if (r.ok && !lastOk.has(r.check_key)) lastOk.set(r.check_key, r.ran_at);
    }

    const place = (r: Row) => ({ ...r, place_name: placeNames.get(r.place_id) ?? r.place_id });
    return json({
      ok: true,
      livemode,
      purchases: purchases.filter((r) => !doneP.has(r.id)).map(place),
      payments: payments.filter((r) => !doneW.has(r.id)).map(place),
      findings: findings
        .map((f) => ({ ...f, currency: currencyOf(f), state:findingState(f, lastOk.get(f.check_key) ?? null, doneF.has(f.id), nowMs) }))
        .filter((f) => f.state === "open" || f.state === "cleared")
        .sort((a, b) => (a.state === b.state ? 0 : a.state === "open" ? -1 : 1)),
      checks: [...latest.values()],
    });
  } catch (e) {
    console.error("[admin-money-issues-list]", errorMessage(e));
    return json({ ok: false, error: errorMessage(e) }, 500);
  }
}
