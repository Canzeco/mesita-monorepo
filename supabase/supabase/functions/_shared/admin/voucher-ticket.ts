// admin-voucher-sales-get's ticket (MESITA-5603, Genesis M table "Voucher
// ticket — Monitor", D2): one voucher purchase as Mesita staff see it. Pure;
// tested by voucher-ticket.test.ts.
//
// The owner's lines are not rebuilt here: `breakdown` is what
// withVoucherBreakdown (_shared/business/monitor.ts) adds to the purchase's
// row in business-place-monitor-list, called on the same purchase and the
// same bonus entries, so the two cannot differ by a centavo.
//
// Two things are staff-only and live under `admin`, a key no Business
// Console answer carries: Stripe's processing fee on the charge, as Stripe
// reported it (stripe-fee.ts; null = not recorded, never an estimate), and
// Mesita's net.
//
//   Mesita's net = Mesita's share − fee returned − Stripe's fee
//                                                  when Mesita paid Stripe
//                = Mesita's share − fee returned   when the place paid Stripe
//                = null                            when the share or the fee
//                  is unknown, or the fee is in another currency than the
//                  purchase (nothing is converted here).
//   The fee returned is fee_refunded_cents (MESITA-5847): the part of
//   Mesita's application fee Stripe gave back with a refund, as Stripe
//   reported it (fee.ts). Stripe keeps its own fee on a refund, so that
//   line is not reduced.

import { type VoucherBreakdown, type VoucherMoneyRow, withVoucherBreakdown } from "../business/monitor.ts";
import { type TicketStatusKey, voucherTicketStatus } from "../tickets/catalog.ts";
import { feeAtCharge } from "../wallet/fee.ts";
import { type SoldVoucher, VOUCHER_SIZE_OF, type VoucherSize } from "./voucher-sales.ts";

/** The purchase columns the ticket reads. */
export type TicketPurchaseRow = VoucherMoneyRow & {
  place_id: string;
  voucher: string | null;
  currency: string;
  status: string;
  dispute_status: string | null;
  paid_at: string | null;
  created_at: string;
  refunded_cents: number | null;
  fee_collected: string | null;
  stripe_fee_cents: number | null;
  stripe_fee_currency: string | null;
  stripe_fee_payer: string | null;
  fee_refunded_cents: number | null;
};

export const TICKET_COLUMNS =
  "id, place_id, voucher, amount_cents, bonus_cents, currency, status, dispute_status, paid_at, created_at, refunded_cents, application_fee_cents, fee_collected, fee_refunded_cents, pay_source, pay_with, stripe_fee_cents, stripe_fee_currency, stripe_fee_payer";

export type AdminVoucherLines = {
  /** Stripe's processing fee on the charge, tax on it included; null = not recorded. */
  stripe_fee_cents: number | null;
  /** The currency Stripe took it in; null with no stored fee. */
  stripe_fee_currency: string | null;
  /** Whose balance paid it: account (the place) or application (Mesita). */
  stripe_fee_payer: "account" | "application" | null;
  /** Null when it cannot be said (see the header). */
  mesita_net_cents: number | null;
  /** Mesita's fee Stripe gave back with a refund, already out of the net. */
  mesita_fee_refunded_cents: number;
  /** Whether the charge carried Mesita's fee (fee.ts); false = the share is
   *  recorded on the row but Stripe moved none of it to Mesita. */
  mesita_fee_at_charge: boolean;
};

export type AdminVoucherTicket = {
  id: string;
  place_id: string;
  place_name: string;
  voucher: string | null;
  size: VoucherSize | null;
  currency: string;
  status: string;
  ticket_status: TicketStatusKey<"voucher"> | null;
  paid_at: string | null;
  created_at: string;
  refunded_cents: number;
  /** The owner's Monitor row's money fields, by the same code. */
  breakdown: VoucherBreakdown;
  admin: AdminVoucherLines;
};

/** The two staff-only lines. Pure. */
export function adminVoucherLines(p: TicketPurchaseRow, mesitaShareCents: number | null): AdminVoucherLines {
  const recorded = p.stripe_fee_cents != null && p.stripe_fee_currency != null && (p.stripe_fee_payer === "account" || p.stripe_fee_payer === "application");
  const fee = recorded ? Number(p.stripe_fee_cents) : null;
  const payer = recorded ? (p.stripe_fee_payer as "account" | "application") : null;
  const returned = Math.max(0, Number(p.fee_refunded_cents ?? 0));
  let net: number | null = null;
  if (mesitaShareCents != null && fee != null) {
    const kept = mesitaShareCents - Math.min(returned, mesitaShareCents);
    if (payer === "account") net = kept;
    else if (p.stripe_fee_currency === p.currency.toLowerCase()) net = kept - fee;
  }
  return {
    stripe_fee_cents: fee,
    stripe_fee_currency: recorded ? p.stripe_fee_currency : null,
    stripe_fee_payer: payer,
    mesita_net_cents: net,
    mesita_fee_refunded_cents: returned,
    mesita_fee_at_charge: feeAtCharge(p),
  };
}

/** One purchase as the admin ticket. `bonusEntries` are the purchase's bonus
 *  entries, the ones business-place-monitor-list reads. Pure. */
export function adminVoucherTicket(
  p: TicketPurchaseRow,
  bonusEntries: Array<{ purchase_id: string | null; available_at: string }>,
  placeName: string,
  nowMs: number,
): AdminVoucherTicket {
  const [row] = withVoucherBreakdown([{ id: p.id, payload: {} }], [p], bonusEntries);
  const breakdown = row.payload as VoucherBreakdown;
  return {
    id: p.id,
    place_id: p.place_id,
    place_name: placeName,
    voucher: p.voucher,
    size: p.voucher ? VOUCHER_SIZE_OF[p.voucher] ?? null : null,
    currency: p.currency.toLowerCase(),
    status: p.status,
    ticket_status: voucherTicketStatus({ ...p, bonus_available_at: breakdown.bonus_available_at }, nowMs),
    paid_at: p.paid_at,
    created_at: p.created_at,
    refunded_cents: Number(p.refunded_cents ?? 0),
    breakdown,
    admin: adminVoucherLines(p, breakdown.mesita_share_cents),
  };
}

export type RecentVoucherPurchase = {
  id: string;
  place_id: string;
  place_name: string;
  voucher: string;
  size: VoucherSize;
  amount_cents: number;
  bonus_cents: number;
  currency: string;
  paid_at: string;
};

/** How many purchases the sales card lists as tickets to open. */
export const RECENT_PURCHASES = 50;

/** The newest sold vouchers of the window, each a ticket to open. A voucher
 *  the page does not sell and an unpaid row are dropped, as in the weeks. Pure. */
export function recentVoucherPurchases(
  sold: readonly SoldVoucher[],
  placeNameOf: (placeId: string) => string,
  limit: number = RECENT_PURCHASES,
): RecentVoucherPurchase[] {
  const rows: RecentVoucherPurchase[] = [];
  for (const p of sold) {
    const size = p.voucher ? VOUCHER_SIZE_OF[p.voucher] : undefined;
    if (!size || !p.paid_at) continue;
    rows.push({
      id: p.id,
      place_id: p.place_id,
      place_name: placeNameOf(p.place_id),
      voucher: p.voucher as string,
      size,
      amount_cents: p.amount_cents,
      bonus_cents: p.bonus_cents,
      currency: p.currency.toLowerCase(),
      paid_at: p.paid_at,
    });
  }
  rows.sort((a, b) => Date.parse(b.paid_at) - Date.parse(a.paid_at) || (a.id < b.id ? 1 : -1));
  return rows.slice(0, limit);
}
