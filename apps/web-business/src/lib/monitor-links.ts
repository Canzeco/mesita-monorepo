// Monitor's links (monitor.ts): where a related row, a guest or a page lives,
// and the search params that filter to one.
import { shortId } from "@/lib/monitor-format";
import { placeTabHref, type PlaceTab } from "@/lib/routes";
import type { LinkKind, MonitorKind, MonitorLink } from "@/lib/monitor-types";
import { word } from "@/i18n/word";

// ── Links ───────────────────────────────────────────────────────────────

const LINK_LABEL: Record<LinkKind, string> = {
  get visit() { return word("monitor.label.visit"); },
  get payment() { return word("monitor.label.payment"); },
  get voucher() { return word("monitor.label.voucher"); },
  get credit() { return word("monitor.label.credit"); },
};

export function linkLabel(link: MonitorLink): string {
  return `${LINK_LABEL[link.kind]} ${shortId(link.id)}`;
}

/** Where a related row lives: its page, filtered to that one row. */
export function linkHref(placeId: string, link: MonitorLink): string {
  const id = encodeURIComponent(link.id);
  switch (link.kind) {
    case "visit":
      return `${placeTabHref(placeId, "visits")}?id=${id}`;
    case "payment":
      return `${placeTabHref(placeId, "money")}?id=${id}`;
    case "voucher":
      return `${placeTabHref(placeId, "vouchers")}?id=${id}`;
    // No credit ledger page: /credits redirects to the Credit card on Payments
    // (MESITA-6275), so a credit movement lands on Vouchers, as the old
    // redirect did.
    case "credit":
      return placeTabHref(placeId, "vouchers");
  }
}

/** "Customer #A1B2C3": the first six of the per-place guest key. */
export function customerLabel(customer: string): string {
  return word("monitor.label.customer", { customer: customerCode(customer) });
}

/** The guest's #code under their name in every Monitor table (MESITA-6549). */
export function customerCode(customer: string): string {
  return `#${customer.slice(0, 6).toUpperCase()}`;
}

/** One guest on Customers. */
export function customerHref(placeId: string, customer: string): string {
  return `${placeTabHref(placeId, "customers")}?id=${encodeURIComponent(customer)}`;
}

/** The page of one kind filtered to one guest. */
export function customerListHref(placeId: string, page: "views" | "visits" | "vouchers" | "gifts" | "money", customer: string): string {
  return `${placeTabHref(placeId, page)}?customer=${encodeURIComponent(customer)}`;
}

/** A Monitor page with the filters it was read with: its Try again after a
 *  failed read is the same read again (MESITA-5943). */
export function monitorPageHref(placeId: string, page: PlaceTab, query: Record<string, string | null | undefined> = {}): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v) q.set(k, v);
  const s = q.toString();
  return `${placeTabHref(placeId, page)}${s ? `?${s}` : ""}`;
}

/** A link kind's page, for "+N" overflow: the parent's guest filter there. */
export function linkKindPage(kind: LinkKind): "visits" | "money" | "vouchers" | null {
  if (kind === "visit") return "visits";
  if (kind === "payment") return "money";
  if (kind === "voucher") return "vouchers";
  if (kind === "credit") return null;
  return null;
}

/** A uuid from a search param (8-4-4-4-12 hex), or null. */
export function uuidParam(v: string | string[] | undefined): string | null {
  const s = Array.isArray(v) ? v[0] : v;
  return s && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) ? s : null;
}

/** A per-place guest key from a search param, or null. */
export function customerParam(v: string | string[] | undefined): string | null {
  const s = Array.isArray(v) ? v[0] : v;
  return s && /^[0-9a-f]{32}$/.test(s) ? s : null;
}

export const NOUN: Record<MonitorKind, { one: string; many: string }> = {
  visits: { one: "visit", many: "visits" },
  vouchers: { one: "voucher", many: "vouchers" },
  payments: { one: "payment", many: "payments" },
  gifts: { one: "gift", many: "gifts" },
};
