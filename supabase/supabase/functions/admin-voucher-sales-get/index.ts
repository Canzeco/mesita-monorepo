// Supabase Edge Function — admin-voucher-sales-get
//
// MESITA-5138: Admin › Offers' voucher sales, by week — the count and
// money of Welcome, Small, Medium and Big voucher sales, per place and in
// total — plus the dispute/chargeback alert: every voucher purchase a
// Stripe dispute has ever touched (Big first — MX$10,000 at +50% bonus),
// flagged on wallet_purchases by connect-event-dispute.ts's charge.dispute.created
// / charge.dispute.closed work (MESITA-3460's door, MESITA-5138's write).
// Read-only; the rates it measures are cashback_defaults, Admin › Offers'
// own editable row.
// super_admins only.
//
// Body: {} for the sales, or { purchase_id } for one purchase's ticket.
// Response: { ok: true, window_weeks, weeks: VoucherSalesWeek[],
//   disputes: DisputedVoucher[], purchases: RecentVoucherPurchase[] }
//   Each dispute carries ticket_status, the purchase's one status from the
//   ticket catalog (_shared/tickets/catalog.ts): processing |
//   paid_bonus_pending | completed | failed | disputed | refunded.
//   `purchases` (MESITA-5603) is the newest 50 sold vouchers of the window,
//   each a ticket to open.
// Response with purchase_id (MESITA-5603, Genesis M table "Voucher ticket"):
//   { ok: true, ticket: AdminVoucherTicket }: the purchase's place, voucher,
//   ticket_status, and `breakdown`, the money fields of the owner's Monitor
//   row built by the same code (_shared/business/monitor.ts): paid_cents,
//   place_share_cents, mesita_share_cents, credits_now_cents, bonus_cents,
//   bonus_available_at, credit_line_cents, payment_method. Plus `admin`,
//   which no Business Console answer carries: stripe_fee_cents (Stripe's
//   processing fee on the charge as Stripe reported it; null = not recorded,
//   never an estimate), stripe_fee_currency, stripe_fee_payer (account |
//   application), mesita_net_cents (Mesita's share, less Stripe's fee when
//   Mesita paid it; null when unknown) and mesita_fee_at_charge. A paid
//   purchase with no stored Stripe fee is read from Stripe once and stored.
// Refusals: 401 · 403 (not a super_admin) · 400 (purchase_id is no uuid) ·
//   404 gone (no such voucher purchase) · 500 { error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readVoucherSales, readVoucherTicket } from "../_shared/admin/voucher-sales-read.ts";

serveJson("admin-voucher-sales-get", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;
  const body = await readJsonOr<{ purchase_id?: unknown }>(req, {});
  if (body.purchase_id == null) return readVoucherSales(admin);
  if (!isUuid(body.purchase_id)) return json({ ok: false, error: "purchase_id must be a uuid" }, 400);
  return readVoucherTicket(admin, body.purchase_id);
});
