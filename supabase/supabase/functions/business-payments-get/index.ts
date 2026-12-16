// Supabase Edge Function — business-payments-get
//
// MESITA-3296: Business › Payments. The place's Stripe account as Stripe last
// said it stands (re-read on every call; webhook-stripe-event, _shared/wallet/connect-events.ts,
// refreshes it on account.updated), and the
// money switches the owner has on. Any manager may read; the owner and Mesita
// staff may change (can_edit).
//
// Body: { place_id: uuid, lang?: "en" | "es-MX" | "pt-BR" }
//   lang (MESITA-5955) is the console's language: credit_questionnaire's
//   questions, hints and sales ranges read in it; English when absent.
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
//                          payouts_paused|restricted (docs/atlas/place-states.md's Place Stripe)
//             cashback: { returning_bps, welcome_bonus_bps, small_bonus_bps, … }
//                          the package every place gives (MESITA-5134)
//             catalog: { voucher_*: { price_cents, bonus_cents, credit_cents,
//                          available_after_sec } }  the read-only table, in the
//                          place's currency (MESITA-5134)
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
//                          options: [{ usd_cents, local_cents }], fee, terms,
//                          can_request, blocked_by, signer } — the request
//                          box: today's rate, the catalog at it, Mesita's fee
//                          range and the terms text; blocked_by: not_owner |
//                          stripe_not_charging | needs_contract (the
//                          Credit Account is not signed at the current
//                          version, MESITA-5577) | currency_unsupported |
//                          pending_exists | fx_unavailable | fx_stale | null,
//                          the first missing step in the request's own order
//             credit_questionnaire: { questions: Question[], last_answers:
//                          { <question key>: answer } | null }  MESITA-5598:
//                          the credit request questionnaire
//                          (_shared/business/credit-questionnaire.ts, the one
//                          place its list is edited), its monthly sales
//                          ranges in the place's currency ("MX$…", "US$…",
//                          MESITA-5651), and the answers of the
//                          place's newest request that carried any, to
//                          pre-fill the next one; last_answers is null with
//                          none, on a failed read of the lines, and for a
//                          reader who cannot edit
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
import { questionnaireLanguage } from "../_shared/business/credit-questionnaire.ts";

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
    lang: questionnaireLanguage(bodyRes.body.lang),
  });
});
