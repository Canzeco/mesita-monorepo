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

/** MESITA-5888: findings are read with no age bound, so one nothing touches
 *  again (a fee_returned_failed on a purchase never refunded again) stays
 *  until it is resolved or a later successful run of its check clears it
 *  (findingState). The rows that are not shown (resolved, old) are dropped
 *  after the read, so the read takes more of them than the page shows. */
const FINDINGS_READ_LIMIT = 1000;

/** MESITA-5888: a finding lists in its subject's Stripe mode only; one whose
 *  subject has no mode of its own (a guest's balance, a Stripe event) has
 *  none (null) and lists in either. */
export function findingModeFilter(livemode: boolean): string {
  return `livemode.eq.${livemode},livemode.is.null`;
}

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

/** Ids read in chunks: a long `in` list would overflow the request URL. */
async function resolvedIds(admin: SupabaseClient, kind: string, ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 200) {
    const { data, error } = await admin.from("wallet_money_issue_resolutions").select("subject_id").eq("subject_kind", kind)
      .in("subject_id", unique.slice(i, i + 200));
    if (error) throw new Error(`resolutions: ${error.message}`);
    for (const r of (data ?? []) as { subject_id: string }[]) out.add(r.subject_id);
  }
  return out;
}

/** Rows read per page, and pages at most: the unresolved issues are read
 *  until LIMIT of them are found, so 200 resolved ones never hide an open one
 *  (MESITA-6203). Past MAX_PAGES the answer says it is capped. */
const ISSUE_PAGE = 200;
const MAX_ISSUE_PAGES = 10;

type IssueRead = { rows: Array<Record<string, unknown> & { id: string; place_id: string }>; capped: boolean };

async function readUnresolved(
  admin: SupabaseClient,
  table: "wallet_purchases" | "wallet_payments",
  fields: string,
  kind: "purchase" | "payment",
  livemode: boolean,
  nowMs: number,
): Promise<IssueRead> {
  const rows: IssueRead["rows"] = [];
  for (let page = 0; page < MAX_ISSUE_PAGES; page++) {
    const { data, error } = await admin.from(table).select(fields).eq("livemode", livemode).or(issueFilter(nowMs))
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(page * ISSUE_PAGE, (page + 1) * ISSUE_PAGE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    const got = (data ?? []) as unknown as IssueRead["rows"];
    const done = await resolvedIds(admin, kind, got.map((r) => r.id));
    for (const r of got) if (!done.has(r.id)) rows.push(r);
    // Enough open ones: more may follow, so say so.
    if (rows.length >= LIMIT) return { rows: rows.slice(0, LIMIT), capped: rows.length > LIMIT || got.length === ISSUE_PAGE };
    if (got.length < ISSUE_PAGE) return { rows, capped: false };
  }
  return { rows, capped: true };
}

/** Each check's latest run and latest ok run, read per check_key: a global
 *  newest-N window lets a busy check push another's last ok run out of it
 *  (MESITA-6203). The keys are the checks seen in a recent window or holding a
 *  finding. */
async function readChecks(admin: SupabaseClient, findingKeys: string[]) {
  const recent = await admin.from("wallet_reconcile_runs").select("check_key").order("ran_at", { ascending: false }).limit(100);
  if (recent.error) throw new Error(`runs: ${recent.error.message}`);
  const keys = [...new Set([...((recent.data ?? []) as { check_key: string }[]).map((r) => r.check_key), ...findingKeys])];
  const cols = "check_key, ran_at, ok, found, error";
  const per = await Promise.all(keys.map(async (key) => {
    const [last, ok] = await Promise.all([
      admin.from("wallet_reconcile_runs").select(cols).eq("check_key", key).order("ran_at", { ascending: false }).limit(1),
      admin.from("wallet_reconcile_runs").select("ran_at").eq("check_key", key).eq("ok", true).order("ran_at", { ascending: false }).limit(1),
    ]);
    if (last.error) throw new Error(`runs: ${last.error.message}`);
    if (ok.error) throw new Error(`runs: ${ok.error.message}`);
    return {
      latest: ((last.data ?? []) as CheckRun[])[0] ?? null,
      lastOk: ((ok.data ?? []) as { ran_at: string }[])[0]?.ran_at ?? null,
      key,
    };
  }));
  const latest: CheckRun[] = [];
  const lastOk = new Map<string, string>();
  for (const r of per) {
    if (r.latest) latest.push(r.latest);
    if (r.lastOk) lastOk.set(r.key, r.lastOk);
  }
  return { latest, lastOk };
}

type CheckRun = { check_key: string; ran_at: string; ok: boolean; found: number; error: string | null };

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
    const [pRead, wRead, fRes] = await Promise.all([
      readUnresolved(admin, "wallet_purchases", PURCHASE_FIELDS, "purchase", livemode, nowMs),
      readUnresolved(admin, "wallet_payments", PAYMENT_FIELDS, "payment", livemode, nowMs),
      admin.from("wallet_reconcile_findings").select("id, check_key, subject_kind, subject_id, detail, first_seen_at, last_seen_at")
        .or(findingModeFilter(livemode)).order("last_seen_at", { ascending: false }).limit(FINDINGS_READ_LIMIT),
    ]);
    if (fRes.error) throw new Error(`findings: ${fRes.error.message}`);
    const purchases = pRead.rows;
    const payments = wRead.rows;
    type Row = (typeof purchases)[number];
    const findings = (fRes.data ?? []) as unknown as { id: string; check_key: string; subject_kind: string; subject_id: string; last_seen_at: string }[];
    const { latest: checks, lastOk } = await readChecks(admin, [...new Set(findings.map((f) => f.check_key))]);

    const subjects = (kind: string) => findings.filter((f) => f.subject_kind === kind).map((f) => f.subject_id);
    const [doneF, placeNames, purchaseCur, paymentCur] = await Promise.all([
      resolvedIds(admin, "finding", findings.map((r) => r.id)),
      names(admin, [...purchases, ...payments].map((r) => r.place_id)),
      subjectCurrencies(admin, "wallet_purchases", subjects("purchase")),
      subjectCurrencies(admin, "wallet_payments", subjects("payment")),
    ]);
    const currencyOf = (f: (typeof findings)[number]) =>
      (f.subject_kind === "purchase" ? purchaseCur : f.subject_kind === "payment" ? paymentCur : null)?.get(f.subject_id) ?? null;

    const place = (r: Row) => ({ ...r, place_name: placeNames.get(r.place_id) ?? r.place_id });
    return json({
      ok: true,
      livemode,
      purchases: purchases.map(place),
      payments: payments.map(place),
      findings: findings
        .map((f) => ({ ...f, currency: currencyOf(f), state: findingState(f, lastOk.get(f.check_key) ?? null, doneF.has(f.id), nowMs) }))
        .filter((f) => f.state === "open" || f.state === "cleared")
        .sort((a, b) => (a.state === b.state ? 0 : a.state === "open" ? -1 : 1))
        .slice(0, LIMIT),
      checks,
      // The purchases, payments or findings read hit a ceiling: more open
      // ones may exist than are listed.
      capped: pRead.capped || wRead.capped || findings.length >= FINDINGS_READ_LIMIT,
    });
  } catch (e) {
    console.error("[admin-money-issues-list]", errorMessage(e));
    return json({ ok: false, error: errorMessage(e) }, 500);
  }
}
