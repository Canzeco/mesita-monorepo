"use server";

// Monitor's lists: visits, vouchers, payments, credits, customers and payouts.
// Server actions over business-* Edge Functions; the shared core is
// lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";
import { EN_T } from "@/i18n/english";
import type { MonitorPeriod } from "@/lib/monitor-period";
import { CURRENCY_MISSING, namesCurrency } from "@/lib/monitor";
import type { CustomerCursor, CustomersPage, MonitorCursor, MonitorFilter, MonitorKind, MonitorPage, PayoutsAnswer, PlaceAdvance } from "@/lib/monitor";

// ── Monitor lists (MESITA-4538) ─────────────────────────

/** One page of a Monitor list: visits, vouchers, payments or credits, each
 *  row with the ids of the rows it relates to. Owners and
 *  Mesita staff only; an editor gets `owner_only`. */
export async function listMonitor(
  placeId: string,
  kind: MonitorKind,
  filter: MonitorFilter = {},
  before?: MonitorCursor,
  /** The CSV export (MESITA-6026): the server skips the analytics it would throw away. */
  noAnalytics = false,
): Promise<Result<MonitorPage>> {
  const r = await efInvoke<MonitorPage>("business-place-monitor-list", {
    place_id: placeId,
    kind,
    ...(filter.customer ? { customer: filter.customer } : {}),
    ...(filter.id ? { id: filter.id } : {}),
    // MESITA-6728: the page's period; the server cuts rows and numbers.
    ...(filter.period ? { period: filter.period } : {}),
    ...(before ? { before } : {}),
    ...(noAnalytics ? { no_analytics: true } : {}),
    // MESITA-7726: this console knows Special vouchers. The server names each
    // voucher row's kind only while the Special gate is on.
    special: true,
    // MESITA-8065: this console draws one row a visit. Where Rewards is on the
    // server joins each visit's card part to its bill.
    ...(kind === "visits" ? { rewards: true } : {}),
  });
  if (!r.ok) return fail(r);
  // MESITA-5850: every amount reads in the currency the server names.
  if (!namesCurrency(r.data)) return { ok: false, error: EN_T("monitor.currencyMissing"), code: CURRENCY_MISSING };
  return { ok: true, data: { ...r.data, kind, rows: r.data.rows ?? [], next: r.data.next ?? null } };
}

/** Monitor › Customers: guests with money rows here, what the place owes each. */
export async function listCustomers(
  placeId: string,
  customer?: string | null,
  before?: CustomerCursor,
  /** The CSV export (MESITA-6026): no analytics, so no read of every customer. */
  noAnalytics = false,
  /** MESITA-6754: the guests seen in the period; what each is owed stays now. */
  period?: MonitorPeriod | null,
): Promise<Result<CustomersPage>> {
  const r = await efInvoke<CustomersPage>("business-place-customers-list", {
    place_id: placeId,
    ...(customer ? { customer } : {}),
    ...(period ? { period } : {}),
    ...(before ? { before } : {}),
    ...(noAnalytics ? { no_analytics: true } : {}),
  });
  if (!r.ok) return fail(r);
  if (!namesCurrency(r.data)) return { ok: false, error: EN_T("monitor.currencyMissing"), code: CURRENCY_MISSING };
  return { ok: true, data: { ...r.data, rows: r.data.rows ?? [], next: r.data.next ?? null } };
}

/** Reports one guest to Mesita (MESITA-7148), by the key Customers shows. */
export async function reportGuest(placeId: string, customer: string, note: string): Promise<Result<null>> {
  const r = await efInvoke<unknown>("business-guest-report", { place_id: placeId, customer, note });
  return r.ok ? { ok: true, data: null } : fail(r);
}

/** Payouts to the place's bank, read live from Stripe. */
export async function getPayouts(placeId: string, before?: string | null, period?: MonitorPeriod | null): Promise<Result<PayoutsAnswer>> {
  const r = await efInvoke<PayoutsAnswer>("business-place-payouts-get", {
    place_id: placeId,
    // MESITA-6754: payouts created in the period; the balance stays now.
    ...(period ? { period } : {}),
    ...(before ? { before } : {}),
  });
  if (!r.ok) return fail(r);
  return { ok: true, data: r.data };
}

/** What Mesita paid the place ahead for its Mesita Capital purchases (MESITA-7762). The
 *  owner and Mesita staff only; `not_available` while Special is off. */
export async function listAdvances(placeId: string): Promise<Result<{ advances: PlaceAdvance[]; timezone: string | null }>> {
  const r = await efInvoke<{ advances: PlaceAdvance[]; timezone: string | null }>("business-place-advances-list", { place_id: placeId });
  return r.ok ? { ok: true, data: { advances: r.data.advances ?? [], timezone: r.data.timezone ?? null } } : fail(r);
}
