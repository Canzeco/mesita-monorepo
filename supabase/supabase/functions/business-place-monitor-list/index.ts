// Supabase Edge Function — business-place-monitor-list
//
// MESITA-4538: Business › Monitor's plain lists. One page of visits,
// vouchers, gifts, payments or credits (the credit ledger) at one place,
// newest first, each row with the ids of the rows it relates to. Access by
// kind (MESITA-6944): visits any member of the place; vouchers and gifts an
// editor or above (a viewer gets 403 viewer_only); payments and credits the
// owner and Mesita staff only (anyone else 403 owner_only). The universe is
// PAYMENTS_STRIPE_MODE's. Guests are per-place keys and masked names; the
// email and the member id never leave this function.
//
// Body: { place_id, kind: visits|vouchers|gifts|payments|credits,
//         customer?: key, id?: uuid, before?: { rank, at, id },
//         no_analytics?: true (the CSV export: no analytics, MESITA-6026),
//         period?: 7d|30d|90d|all (MESITA-6728, MESITA-6861; default all;
//                  week|month still accepted from older phone builds),
//         special?: true (MESITA-7726),
//         rewards?: true, part?: reward|bill (visits only, MESITA-7739) }
//
// MESITA-7739, `rewards`: a client that draws a visit's two parts sends
// `rewards: true`. Where Rewards is on, the answer says `rewards: true`, each
// Visits row's payload carries `reward` = { visits, full, given } or null (on
// the first bill that guest paid that day), and a day with a scan and no paid
// bill is a row of its own, status "reward". `part` keeps the visits with
// that part and answers no analytics. Anywhere else the answer is as before.
// 503 try_again when the switches could not be read.
//
// MESITA-7726, `special`: a client that knows Special vouchers sends
// `special: true`. Only then, and only while the flag `special_vouchers` AND
// money_config.collect_special_share are on, each Vouchers row's payload
// carries `voucher_kind`: standard | special | bid (voucherKindOf). On a
// Special row place_share_cents is the place's share of the price and
// mesita_share_cents is Mesita's share. Otherwise the key is absent.
//
// MESITA-6728: `period` cuts the rows and the analytics to the last 7, 30 or
// 90 days or all time; the legacy `week` and `month` start on Monday and on
// the 1st on the place's calendar (_shared/business/monitor-period.ts).
// Response: { ok, test_mode, kind, timezone, rows, next, accounts, analytics?, refund_note?, invoice_note? }
//
// MESITA-7160: every row carries `account` = { id, number, stripe_account_id }
// or null, the Commerce account and the Stripe account it happened on, and
// `accounts` is how many Commerce accounts the place has had (0 with no row).
//
// MESITA-5649: a Vouchers page carries `refund_note` = { en, es }, the line
// the console draws where a refund would be (nobody refunds a voucher
// purchase, MESITA-7114), the checkout lines' staff_refund.
// MESITA-5876: and `invoice_note` = { en, es }, the voucher ticket's invoice
// line, the guest's own (invoice through guestCheckoutCopy).
//
// MESITA-4677 (Pato: "add analytics to visits and vouchers too"; gifts since
// MESITA-5368): on the first, unfiltered page of visits, vouchers or gifts,
// `analytics` is synthesized here from every raw row (place_visit_rows,
// wallet_purchases, wallet_gifts; the same rows the list shows), read in pages. Nothing is stored (Rules §2).
//
// MESITA-4682: Visits rows carry how each bill was settled (card, credit,
// outside) and split tables; Payments lists Stripe card charges only.
//
// MESITA-5585 (Genesis D3): a Vouchers row's payload also carries its money
// breakdown, read from the purchase row and its bonus entry: paid_cents,
// place_share_cents, mesita_share_cents (the stored application_fee_cents;
// both shares null on a purchase stored before fees were recorded),
// credits_now_cents, bonus_cents, bonus_available_at, credit_line_cents and
// payment_method (card | express | apple_pay | google_pay).
//
// MESITA-4766: the Stories list (MESITA-4732) went with Instagram Stories.
// Credits rows carry the cashback line (reason).


import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canEdit, canManage, requirePlaceAccess, viewerRefused } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { isCustomerKey, MONITOR_KINDS } from "../_shared/business/monitor.ts";
import { listMonitor } from "../_shared/business/monitor-list.ts";
import { isMonitorPeriod } from "../_shared/business/monitor-period.ts";

serveJson("business-place-monitor-list", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const b = bodyRes.body;
  if (!isUuid(b.place_id)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  if (typeof b.kind !== "string" || !(MONITOR_KINDS as readonly string[]).includes(b.kind)) {
    return json({ ok: false, error: "kind must be visits, vouchers, gifts, payments or credits" }, 400);
  }
  if (b.customer != null && !isCustomerKey(b.customer)) return json({ ok: false, error: "customer must be a customer key" }, 400);
  if (b.period != null && !isMonitorPeriod(b.period)) return json({ ok: false, error: "period must be 7d, 30d, 90d or all" }, 400);
  if (b.id != null && !isUuid(b.id)) return json({ ok: false, error: "id must be a uuid" }, 400);
  if (b.part != null && b.part !== "reward" && b.part !== "bill") return json({ ok: false, error: "part must be reward or bill" }, 400);
  const before = (b.before ?? null) as { rank?: unknown; at?: unknown; id?: unknown } | null;
  if (
    before &&
    (typeof before.at !== "string" || Number.isNaN(Date.parse(before.at)) || !isUuid(before.id) || !(typeof before.rank === "number" && Number.isInteger(before.rank)))
  ) {
    return json({ ok: false, error: "before must be { rank, at, id }" }, 400);
  }

  const access = await requirePlaceAccess(admin, user, b.place_id);
  if (access instanceof Response) return access;
  // MESITA-6944: visits are every member's; vouchers and gifts an editor's
  // too; payments and credits stay the owner's.
  if (b.kind === "payments" || b.kind === "credits") {
    if (!canManage(access.role)) return json({ ok: false, code: "owner_only", error: "Only the place's owner sees these" }, 403);
  } else if (b.kind !== "visits" && !canEdit(access.role)) {
    return viewerRefused("Viewers don't see these");
  }

  return await listMonitor(admin, { place_id: b.place_id, kind: b.kind, customer: b.customer, id: b.id, no_analytics: b.no_analytics === true, period: isMonitorPeriod(b.period) ? b.period : "all", special: b.special === true, rewards: b.rewards === true, part: b.part as "reward" | "bill" | null | undefined }, before);
});
