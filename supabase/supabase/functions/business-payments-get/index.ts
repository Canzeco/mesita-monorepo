// Supabase Edge Function — business-payments-get
//
// MESITA-3296: Business › Payments. The place's Stripe account as Stripe last
// said it stands (re-read on every call; webhook-stripe-event, _shared/wallet/connect-events.ts,
// refreshes it on account.updated), and the
// money switches the owner has on. Any manager may read; the owner and Mesita
// staff may change (can_edit).
//
// Body: { place_id: uuid, special?: true }
//   MESITA-7718, `special`: a client that knows Special vouchers sends
//   `special: true`. Only then, and only while the flag `special_vouchers`
//   AND money_config.collect_special_share are on, the ledger counts the
//   place's Special sales: their rows carry voucher: special_small |
//   special_big and voucher_kind: "special" (kind stays "voucher";
//   mesita_fee_cents is Mesita's share of the sale), and they are in the
//   sums. For every other client they are in neither the rows nor the sums.
//   A place with no Special sale gets the same answer either way.
//   MESITA-7726: under the same two conditions the answer also carries
//   `special` (_shared/business/payments-special.ts), one block beside the
//   page's own keys: { capacity: { limit_cents, used_cents, currency } | null,
//   capacity_partial: { limit_cents, used_cents, currency } | null (MESITA-7792:
//   set instead of capacity, and every left_count is null, while an open
//   advance was paid to another owner),
//   lines (the special lines, as credit_lines), catalog (the request box for
//   Mesita Capital, its own terms) | null, decision (the newest unread
//   decision on a Mesita Capital request) | null, advance: selling |
//   sold_out | paused | none, stopped: owner | guarantor | closing |
//   no_capacity | stripe | mesita | vouchers_off | other | null (why nothing
//   Special sells whatever the advances and left_count say; a client reads a
//   value it does not know as other), offers: [{ voucher: special_small |
//   special_big, price_cents, bonus_cents, credit_cents, your_share_cents,
//   mesita_share_cents, left_count }] }. Without them the key is absent.
//   Example request:  { "place_id": "5b0b7d0e-7a52-4a55-9a53-0c1f6d1c2a11", "special": true }
//   Example response: { "ok": true, "can_edit": true, "test_mode": true, "ledger": { "currency": "mxn", "rows": [
//     { "id": "0f2f4f1e-…", "kind": "voucher", "at": "2027-02-11T18:04:11Z", "voucher": "special_small",
//       "paid_cents": 20000, "stripe_fee_cents": 812, "mesita_fee_cents": 18000, "net_cents": 1188,
//       "refunded": false, "voucher_kind": "special" }], "rows_total": 1, "capped": false } }
// Response: { ok: true, can_edit, test_mode,
//             account: { state: none|onboarding|ready|restricted, ... },
//             settings: { loyalty_cards, cash_payments, pay_cards, voucher_200,
//                         ..., voucher_5000 },
//             contract: { signed, outdated, signed_at, terms_version, text },
//                          the credits agreement (MESITA-3589), independent of
//                          Stripe; signed only at the current version, outdated
//                          when an older version is live (MESITA-5134);
//                          text is the version to sign. signed_by_email and
//                          signed_text (MESITA-5604): the live signature's
//                          signer and the exact text it signed (by its stored
//                          sha256), null when unknown, never a newer text
//             guarantor (MESITA-7125): { required, state: not_required|
//                          needs_contract|none|invited|signed, invited_at,
//                          signed_at, legal_name, blocks_sales } | null
//                          null on a failed read; not_required today
//             account.stage: none|onboarding|in_review|connected|action_needed|
//                          payouts_paused|restricted (docs/places/place-states.md's Place Stripe)
//             cashback: { returning_bps, small_bonus_bps, … }
//                          the package every place gives (MESITA-5134)
//             catalog: { voucher_*: { price_cents, bonus_cents, credit_cents,
//                          available_after_sec } }  the read-only table, in the
//                          place's currency (MESITA-5134)
//             currency_open (MESITA-7561): true while nothing locks the
//                          currency, so the terms let the owner pick it
//             vouchers_on_sale, vouchers_paused: off|stripe|paused|no_line|limit|
//                          new_owner|guarantor|null
//                          the one Prepay flag and why not (the banner)
//             stock (MESITA-5300): { room_cents, left: { voucher: n } } | null,
//             credit_limit: { limit_cents, outstanding_cents, currency,
//                          tier: credit_lines, next: null, fee_bps,
//                          fee_line_id }
//                          MESITA-5409: the limit is the sum of the place's
//                          live credit lines (place_credit_limit_info, in this
//                          server's Stripe universe); fee_bps is Mesita's fee
//                          today and fee_line_id the line it comes from;
//                          outstanding is wallet_place_outstanding, the
//                          voucher buy's read. null when either read fails.
//             credit_lines: CreditLineView[] (_shared/business/credit-lines-views.ts), every
//                          line oldest first, the live ones with seq, used
//                          and remaining by the chain rule; null on a failed read
//             credit_line_catalog: { currency, supported, fx, fx_error,
//                          options: [{ usd_cents, local_cents, open,
//                          needs_usd_cents, closed_code }], fee, terms,
//                          can_request, blocked_by, signer } — the balance
//                          limit box (MESITA-7407): each new total with what
//                          it would be in the place's money today, Mesita's
//                          fee range and the terms text; blocked_by:
//                          not_owner | needs_contract | currency_unsupported |
//                          pending_exists | approved_waiting |
//                          fx_unavailable | fx_stale | null, the first missing
//                          step in the request's own order
//             google (MESITA-7684): { texts: { en, es-MX: { title, details } }
//                          | null (no voucher On), link, google_place_id,
//                          days, opens_30d | null } the Offer Commerce ›
//                          Google shows (_shared/business/google-offer.ts)
//             instagram_url: the place profile's Instagram link, or null
//             timezone: the place's IANA zone (placeZone, MESITA-5975), the
//                          clock cash_due's times print in
//             came_back: { guests, spent_cents, days } | null  MESITA-5069:
//                          guests who paid with credit here after earning
//                          cashback here, last 30 days
//             ledger (MESITA-6649): { currency, periods: { day, week, month:
//                          { from, bill, voucher, bid, total: { count,
//                          sales_cents, stripe_fee_cents, stripe_fee_missing,
//                          mesita_fee_cents, net_cents, free_count } } },
//                          rows: [{ id, kind: bill|voucher|bid, at, voucher,
//                          paid_cents, stripe_fee_cents|null,
//                          mesita_fee_cents, net_cents|null, refunded }],
//                          rows_total, capped } | null  the fee breakdown in
//                          the place's clock (_shared/business/payments-ledger.ts);
//                          Stripe's fee is the one Stripe reported, null
//                          until it has; null on a failed read

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { startTimer } from "../_shared/core/timing.ts";
import { readPaymentsPage } from "../_shared/business/payments-page.ts";

serveJson("business-payments-get", async (req) => {
  const timer = startTimer("business-payments-get");
  const ctx = await requireBusinessRequest(req);
  timer.mark("auth");
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  timer.mark("access");
  if (access instanceof Response) return access;

  return await readPaymentsPage({ admin, user, timer }, {
    placeId,
    canEdit: canManage(access.role),
    special: bodyRes.body.special === true,
  });
});
