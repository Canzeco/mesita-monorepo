// business-place-monitor-list's page (MESITA-5448): one page of a Monitor
// list at one place, and on the first unfiltered page its analytics (never
// for `no_analytics`, the CSV export's read, MESITA-6026).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { readBoostPlace } from "../premier/boost.ts";
import { chunked } from "../core/postgrest.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { guestCheckoutCopy } from "../wallet/checkout-copy.ts";
import { readRewardsGate, tryAgainRefusal } from "../rewards/gate.ts";
import { readCheckoutCopy } from "../wallet/checkout-copy-read.ts";
import { maskMonitorRow, type MonitorKind, placeCurrency, type VoucherMoneyRow, withRowCurrency, withVisitRefs, withVoucherBreakdown, withVoucherKind } from "./monitor.ts";
import { NOT_TAKEN, notTaken } from "../wallet/quick-settle.ts";
import { specialShown } from "../wallet/special.ts";
import { readActivityAccounts } from "./activity-accounts.ts";
import { periodSince, withinPeriod, type MonitorPeriod } from "./monitor-period.ts";
import { zoneOr } from "../core/local-time.ts";
import { synthesizeGifts, synthesizeVisits, synthesizeVouchers, type GiftRow, type VisitRow, type VoucherRow } from "./monitor-analytics.ts";

const PAGE = 1000;
/** Ids per side read (MESITA-5652): an `in` list rides in the URL. */
export const SIDE_CHUNK = 100;

type MonitorListInput = {
  place_id: string;
  kind: string;
  customer?: unknown;
  id?: unknown;
  /** The CSV export (MESITA-6026): never compute the analytics. */
  no_analytics?: boolean;
  /** MESITA-6728: the page's period; rows and analytics both follow it. */
  period?: MonitorPeriod;
  /** MESITA-7726: the client sent `special: true`. */
  special?: boolean;
  /** MESITA-8065: the client draws a visit's card part (`rewards: true`). */
  rewards?: boolean;
};

/** One page of `b.kind` at the place; `before` already checked by the door. */
export async function listMonitor(
  admin: SupabaseClient,
  b: MonitorListInput,
  before: { rank?: unknown; at?: unknown; id?: unknown } | null,
): Promise<Response> {
  const placeRes = await readBoostPlace(admin, b.place_id);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);

  const livemode = paymentsLivemode();
  const currency = placeCurrency(placeRes.place);
  // MESITA-6728: the period's first instant on the place's calendar.
  const since = periodSince(b.period ?? "all", zoneOr(placeRes.place?.timezone), new Date());
  // MESITA-8065: only a client that asks, and only where Rewards is on. A
  // switch that cannot be read is a retry, never a list missing its stamps.
  const gate = b.kind === "visits" && b.rewards === true ? await readRewardsGate(admin, b.place_id) : { on: false };
  if (!gate) return tryAgainRefusal();
  const rewards = gate.on;
  const wantsAnalytics = !b.no_analytics && !before && b.customer == null && b.id == null && (b.kind === "visits" || b.kind === "vouchers" || b.kind === "gifts");
  const analyticsP = wantsAnalytics ? readAnalytics(admin, b.place_id, livemode, b.kind as "visits" | "vouchers" | "gifts", since) : null;
  const { data, error } = await admin.rpc("place_monitor_list", {
    p_place_id: b.place_id,
    p_livemode: livemode,
    p_kind: b.kind,
    p_customer: b.customer ?? null,
    p_id: b.id ?? null,
    p_before: before ? { rank: Number(before.rank), at: before.at, id: before.id } : null,
    // Named only when on: a caller that never asks sends the six it always sent.
    ...(rewards ? { p_rewards: true } : {}),
  });
  if (error) {
    console.error(`[monitor] kind=${b.kind} place=${b.place_id} error=${error.message}`);
    return json({ ok: false, error: `place_monitor_list: ${error.message}` }, 500);
  }

  const analytics = analyticsP ? await analyticsP : null;
  if (analytics && "error" in analytics) {
    console.error(`[monitor] analytics kind=${b.kind} place=${b.place_id} error=${analytics.error}`);
    return json({ ok: false, error: `analytics: ${analytics.error}` }, 500);
  }

  const s = (data ?? {}) as { rows?: Array<Record<string, unknown>>; next?: unknown };
  // Newest first: once a row is older than the period, no later page holds one.
  const period = withinPeriod(s.rows ?? [], since);
  let rows = period.rows;
  // MESITA-8110: Quick Checkout vouchers nobody took yet.
  let untaken = new Set<string>();
  // MESITA-5585: a voucher row also answers its money breakdown. It is a
  // side read (MESITA-5652): when it fails the rows go out as the list read
  // them, without the breakdown keys.
  if (b.kind === "vouchers" && rows.length) {
    const money = await readVoucherMoney(admin, b.place_id, livemode, rows.map((r) => String(r.id)));
    if ("error" in money) console.error(`[monitor] breakdown place=${b.place_id} error=${money.error}`);
    else {
      rows = withVoucherBreakdown(rows, money.purchases, money.bonusAt);
      untaken = new Set(money.purchases.filter(notTaken).map((p) => p.id));
    }
  }
  // MESITA-8051: a visit row also answers Stripe's reference of each card
  // part, so the place finds the payment a guest asks an invoice for. A side
  // read, as the breakdown is: when it fails the rows go out without it.
  if (b.kind === "visits" && rows.length) {
    const refs = await readVisitRefs(admin, b.place_id, livemode, rows.map((r) => String(r.id)));
    if ("error" in refs) console.error(`[monitor] refs place=${b.place_id} error=${refs.error}`);
    else rows = withVisitRefs(rows, refs.parts);
  }
  // MESITA-7726: each voucher row names its kind (Standard, Special, Bid)
  // for a client that asks while the Special gate is on; otherwise the rows
  // go out as they always did.
  if (b.kind === "vouchers" && rows.length && await specialShown(admin, b.special === true)) rows = withVoucherKind(rows);
  const accounts = await readActivityAccounts(admin, b.place_id, b.kind as MonitorKind, rows.map((r) => String(r.id)));
  return json({
    ok: true,
    test_mode: !livemode,
    kind: b.kind,
    timezone: zoneOr(placeRes.place?.timezone),
    // MESITA-5850: the place's currency, for the totals, and each row's own.
    currency,
    rows: withRowCurrency(rows.map(maskMonitorRow), currency).map((r) => ({ ...r, ...(untaken.has(String(r.id)) ? { guest: NOT_TAKEN } : {}), account: accounts.of(r.id) })),
    // MESITA-7160: how many Merchant accounts the place has had.
    accounts: accounts.accounts,
    next: period.cut ? null : (s.next ?? null),
    // MESITA-8065: each row's payload carries `reward`, the visit's card part or null.
    ...(rewards ? { rewards: true } : {}),
    ...(analytics ? { analytics: analytics.value } : {}),
    // MESITA-5649: a voucher row has no refund; this line says who makes one.
    // MESITA-5876: and the ticket's invoice line, the guest's own (Admin ›
    // Translation), so a saved wording reaches the owner too.
    ...(b.kind === "vouchers" ? await voucherNotes(admin) : {}),
  });
}

/** A Vouchers page's two configured lines, each { en, es }: where a refund
 *  would be (staff_refund) and the ticket's invoice line, read through
 *  guestCheckoutCopy so only the guest's own lines reach the ticket. */
async function voucherNotes(admin: SupabaseClient) {
  const copy = await readCheckoutCopy(admin);
  return { refund_note: copy.staff_refund, invoice_note: guestCheckoutCopy(copy).invoice };
}

/** The money columns of one page of voucher purchases and when each bonus
 *  lands (MESITA-5585): the stored fee, the payment method, the bonus entry.
 *  At most SIDE_CHUNK ids per query. Any failure, a thrown one included, is
 *  `{ error }` for the whole page: never half a breakdown (MESITA-5652). */
async function readVisitRefs(
  admin: SupabaseClient,
  placeId: string,
  livemode: boolean,
  ids: string[],
): Promise<{ parts: Array<{ bill_id: string | null; stripe_payment_intent_id: string | null }> } | { error: string }> {
  const parts: Array<{ bill_id: string | null; stripe_payment_intent_id: string | null }> = [];
  try {
    for (const chunk of chunked([...new Set(ids)], SIDE_CHUNK)) {
      const { data, error } = await admin
        .from("wallet_payments")
        .select("bill_id, stripe_payment_intent_id")
        .eq("place_id", placeId)
        .eq("livemode", livemode)
        .eq("part", "card")
        .not("paid_at", "is", null)
        .not("stripe_payment_intent_id", "is", null)
        .in("bill_id", chunk)
        .order("created_at");
      if (error) return { error: error.message };
      parts.push(...((data ?? []) as typeof parts));
    }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  return { parts };
}

async function readVoucherMoney(
  admin: SupabaseClient,
  placeId: string,
  livemode: boolean,
  ids: string[],
): Promise<{ purchases: VoucherMoneyRow[]; bonusAt: Array<{ purchase_id: string | null; available_at: string }> } | { error: string }> {
  const purchases: VoucherMoneyRow[] = [];
  const bonusAt: Array<{ purchase_id: string | null; available_at: string }> = [];
  try {
    for (const chunk of chunked([...new Set(ids)], SIDE_CHUNK)) {
      const [p, bonus] = await Promise.all([
        admin
          .from("wallet_purchases")
          .select("id, amount_cents, bonus_cents, application_fee_cents, pay_source, pay_with, stripe_payment_intent_id, paid_by, claimed_at")
          .eq("place_id", placeId)
          .eq("livemode", livemode)
          .in("id", chunk),
        admin
          .from("wallet_entries")
          .select("purchase_id, available_at")
          .eq("place_id", placeId)
          .eq("livemode", livemode)
          .eq("kind", "bonus")
          .in("purchase_id", chunk),
      ]);
      if (p.error) return { error: `wallet_purchases: ${p.error.message}` };
      if (bonus.error) return { error: `wallet_entries: ${bonus.error.message}` };
      purchases.push(...((p.data ?? []) as VoucherMoneyRow[]));
      bonusAt.push(...((bonus.data ?? []) as Array<{ purchase_id: string | null; available_at: string }>));
    }
  } catch (err) {
    return { error: errorMessage(err) };
  }
  return { purchases, bonusAt };
}

/** Every raw row the list shows, in pages. Same filters as place_monitor_list. */
async function readAll<T>(
  query: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<{ rows: T[] } | { error: string }> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) return { error: error.message };
    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < PAGE) return { rows };
  }
}

async function readAnalytics(
  admin: SupabaseClient,
  placeId: string,
  livemode: boolean,
  kind: "visits" | "vouchers" | "gifts",
  since: Date | null = null,
): Promise<{ value: unknown } | { error: string }> {
  const now = Date.now();
  // MESITA-6728: only the period's rows count.
  const inPeriod = <T extends { at: string }>(xs: T[]): T[] => (since ? xs.filter((x) => Date.parse(x.at) >= since.getTime()) : xs);
  if (kind === "gifts") {
    const r = await readAll<GiftRow & { id: string; created_at: string }>(
      (from, to) =>
        admin
          .from("wallet_gifts")
          .select("id, sender_id, recipient_id, created_at, status, amount_cents, currency")
          .eq("place_id", placeId)
          .eq("livemode", livemode)
          .order("created_at")
          .order("id")
          .range(from, to),
    );
    if ("error" in r) return r;
    return { value: synthesizeGifts(inPeriod(r.rows.map((g) => ({ ...g, at: g.created_at }))), now) };
  }
  if (kind === "visits") {
    // place_visit_rows is the one rule for which bills are Visits (MESITA-4682).
    const r = await readAll<VisitRow>(
      (from, to) =>
        admin
          .rpc("place_visit_rows", { p_place_id: placeId, p_livemode: livemode })
          .order("at")
          .order("id")
          .range(from, to),
    );
    if ("error" in r) return r;
    const rows: VisitRow[] = r.rows
      .map((t) => ({ consumer_id: t.consumer_id, at: t.at, status: t.status, bill_cents: t.bill_cents, tip_cents: t.tip_cents, credit_cents: t.credit_cents }));
    return { value: synthesizeVisits(inPeriod(rows), now) };
  }
  const r = await readAll<VoucherRow & { paid_at: string }>(
    (from, to) =>
      admin
        .from("wallet_purchases")
        .select("id, consumer_id, paid_at, amount_cents, bonus_cents, refunded_cents, application_fee_cents")
        .eq("place_id", placeId)
        .eq("livemode", livemode)
        .not("paid_at", "is", null)
        .order("paid_at")
        .order("id")
        .range(from, to),
  );
  if ("error" in r) return r;
  return { value: synthesizeVouchers(inPeriod(r.rows.map((v) => ({ ...v, at: v.paid_at }))), now) };
}
