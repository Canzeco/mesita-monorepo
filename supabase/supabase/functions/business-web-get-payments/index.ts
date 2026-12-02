// Supabase Edge Function — business-web-get-payments
//
// MESITA-3296: Business › Payments. The place's Stripe account as Stripe last
// said it stands (re-read on every call: there is no webhook yet), and the
// money switches the owner has on. Any manager may read; the owner and Mesita
// staff may change (can_edit).
//
// Body: { place_id: uuid }
// Response: { ok: true, can_edit, test_mode,
//             account: { state: none|onboarding|ready|restricted, ... },
//             settings: { loyalty_cards, cash_payments, pay_cards, voucher_200,
//                         ..., voucher_vip },
//             contract: { signed, outdated, signed_at, terms_version, text },
//                          the credits agreement (MESITA-3589), independent of
//                          Stripe; signed only at the current version, outdated
//                          when an older version is live (MESITA-5134)
//             account.stage: none|onboarding|in_review|connected|action_needed|
//                          payouts_paused|restricted (Main §10's Place Stripe)
//             code_set,    whether the place has a code
//             staff_codes: [{ id, name, code }] (who manages the place
//                          only, else []; MESITA-5218: one per waiter),
//             fee: { hold, invoice },
//             cashback: { returning_bps, welcome_bonus_bps, small_bonus_bps, … }
//                          the package every place gives (MESITA-5134)
//             catalog: { voucher_*: { price_cents, bonus_cents, credit_cents,
//                          available_after_sec } }  the read-only table, in the
//                          place's currency (MESITA-5134)
//             vouchers_on_sale, vouchers_paused: off|stripe|paused|limit|null
//                          the one Prepay flag and why not (the banner)
//             fee: Mesita's fee invoice (MESITA-3461):
//                          hold = cards are off until it is paid; invoice =
//                          the one to pay (amount, due, Stripe's page)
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
//             credit_lines: CreditLineView[] (_shared/credit-lines.ts), every
//                          line oldest first, the live ones with seq, used
//                          and remaining by the chain rule; null on a failed read
//             credit_line_catalog: { currency, supported, fx, fx_error,
//                          options: [{ usd_cents, local_cents }], fee, terms,
//                          can_request, blocked_by, signer } — the request
//                          box: today's rate, the catalog at it, Mesita's fee
//                          range and the terms text; blocked_by: not_owner |
//                          stripe_not_charging | currency_unsupported |
//                          pending_exists | fx_unavailable | fx_stale | null
//             instagram_url: the place profile's Instagram link, or null
//             came_back: { guests, spent_cents, days } | null  MESITA-5069:
//                          guests who paid with credit here after earning
//                          cashback here, last 30 days

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/http.ts";
import { requireBusinessRequest } from "../_shared/request.ts";
import { canManage, requirePlaceAccess } from "../_shared/place-access.ts";
import { isUuid } from "../_shared/place-id.ts";
import { accountView, LOYALTY_CARDS_TERMS_TEXT, readAccount, readContract, readSettings, refreshAccount } from "../_shared/payments.ts";
import { FEE_INVOICE_COLUMNS, type FeeInvoiceRow, feeView } from "../_shared/fee-billing.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../_shared/stripe.ts";
import { errorMessage } from "../_shared/errors.ts";
import { readVoucherPlace } from "../_shared/wallet.ts";
import { CASHBACK_DEFAULTS, readCashbackRates } from "../_shared/cashback.ts";
import { catalogLines, readPlaceOutstanding, vouchersOnSale, vouchersLeft } from "../_shared/vouchers.ts";
import { voucherBonusFrom } from "../_shared/cashback.ts";
import { moneyState } from "../_shared/money-state.ts";
import { readMoneyConfig } from "../_shared/money-config.ts";
import { stripeStateOf } from "../_shared/payments.ts";
import { readCameBack } from "../_shared/came-back.ts";
import { type CreditLineView, lineViews, readCatalog, readPlaceLines } from "../_shared/credit-lines.ts";

type CreditLimitStep = { step: "credits" | "stripe"; limit_cents: number };
type CreditLimitView = {
  limit_cents: number | null;
  outstanding_cents: number;
  currency: string;
  tier: "credit_lines";
  next: CreditLimitStep | null;
  fee_bps: number | null;
  fee_line_id: string | null;
};

const CREDIT_LIMIT_TIERS = new Set(["credit_lines"]);

/** MESITA-4732: place_credit_limit_info's jsonb as the Offers page reads it;
 *  null when the place has none (no such place). */
function creditLimitView(info: unknown, outstandingCents: number, currency: string): CreditLimitView | null {
  if (!info || typeof info !== "object") return null;
  const row = info as { limit_cents?: unknown; currency?: unknown; tier?: unknown; next?: unknown; fee_bps?: unknown; fee_line_id?: unknown };
  const tier = String(row.tier ?? "");
  if (!CREDIT_LIMIT_TIERS.has(tier)) return null;
  const next = row.next && typeof row.next === "object" ? row.next as { step?: unknown; limit_cents?: unknown } : null;
  return {
    limit_cents: row.limit_cents === null || row.limit_cents === undefined ? null : Number(row.limit_cents),
    outstanding_cents: outstandingCents,
    currency: typeof row.currency === "string" && row.currency ? row.currency : currency,
    tier: tier as CreditLimitView["tier"],
    next: next && (next.step === "credits" || next.step === "stripe")
      ? { step: next.step, limit_cents: Number(next.limit_cents ?? 0) }
      : null,
    fee_bps: row.fee_bps === null || row.fee_bps === undefined ? null : Number(row.fee_bps),
    fee_line_id: typeof row.fee_line_id === "string" ? row.fee_line_id : null,
  };
}

/** MESITA-5409: "Signing as <owner name>": the Google profile's name. */
function signerName(meta: unknown): string | null {
  const m = (meta ?? {}) as { full_name?: unknown; name?: unknown };
  const n = typeof m.full_name === "string" ? m.full_name : typeof m.name === "string" ? m.name : "";
  return n.trim() || null;
}

serveJson("business-web-get-payments", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  let account = await readAccount(admin, placeId);
  const key = paymentsStripeKey();
  if (account && key) {
    try {
      account = await refreshAccount(admin, stripeClient(key), account, paymentsLivemode());
    } catch (err) {
      // Stripe unreachable, or the account gone from this universe: answer
      // what the row last said rather than nothing.
      console.error(`[business-web-get-payments] refresh: ${errorMessage(err)}`);
    }
  }
  const [settings, contract] = await Promise.all([readSettings(admin, placeId), readContract(admin, placeId)]);
  // MESITA-3913: the one currency of this place's Loyalty Cards.
  const placeRes = await readVoucherPlace(admin, placeId);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  const placeRow = placeRes.place;
  // MESITA-5218: the place's codes, one per waiter; the codes only for who manages the place (MESITA-4886).
  const { data: codeRows, error: codeErr } = await admin.from("place_waiters").select("id, name, code, created_at")
    .eq("place_id", placeId).is("removed_at", null).order("created_at", { ascending: true });
  if (codeErr) return json({ ok: false, error: `place_waiters: ${codeErr.message}` }, 500);
  const { data: invoices, error: feeErr } = await admin
    .from("place_fee_invoices")
    .select(FEE_INVOICE_COLUMNS)
    .eq("place_id", placeId)
    .eq("livemode", paymentsLivemode())
    .in("status", ["open", "uncollectible"])
    .order("created_at", { ascending: true })
    .limit(10);
  if (feeErr) return json({ ok: false, error: `place_fee_invoices: ${feeErr.message}` }, 500);
  // CREDITS BALANCE (MESITA-3946, Pato: "Credits Balance"): the credit guests
  // hold here now, Available + Pending, the sum Operations › Money shows. An
  // empty window keeps place_money_summary to that sum; a failed read is null.
  const now = new Date().toISOString();
  const { data: summary, error: sumErr } = await admin.rpc("place_money_summary", {
    p_place_id: placeId,
    p_from: now,
    p_to: now,
    p_livemode: paymentsLivemode(),
    p_before: null,
    p_before_id: null,
  });
  if (sumErr) console.error(`[business-web-get-payments] place_money_summary: ${sumErr.message}`);
  const sum = (summary ?? null) as { available_cents?: unknown; pending_cents?: unknown } | null;
  const credits_balance = sumErr || !sum
    ? null
    : { available_cents: Number(sum.available_cents ?? 0), pending_cents: Number(sum.pending_cents ?? 0) };
  // No Staff QR any more (MESITA-3734): the waiter code is the one staff key.
  const hold = account?.livemode === paymentsLivemode() && account?.fee_hold === true;
  const { data: dueRows } = await admin.from("guest_pay_attempts")
    .select("id, cash_cents, credit_cents, guest_label, created_at")
    .eq("place_id", placeId)
    // A bill the credits cover whole waits for its waiter too (MESITA-4889).
    .or("status.eq.due,and(status.eq.opening,tender.eq.credits,held_at.not.is.null)")
    .order("created_at", { ascending: true });
  // MESITA-4698: a failed read shows the defaults rather than no page.
  const cashback = await readCashbackRates(admin, placeId).catch((err) => {
    console.error(`[business-web-get-payments] cashback: ${errorMessage(err)}`);
    return { ...CASHBACK_DEFAULTS };
  });
  // MESITA-4732: the Credit Limit box and the read-only Place Username.
  const currency = String(placeRow?.currency ?? "MXN").toUpperCase();
  const [limitRes, outstanding, profileRes, came_back] = await Promise.all([
    admin.rpc("place_credit_limit_info", { p_place_id: placeId, p_livemode: paymentsLivemode() }),
    readPlaceOutstanding(admin, placeId, currency, paymentsLivemode()).catch((err) => {
      console.error(`[business-web-get-payments] wallet_place_outstanding: ${errorMessage(err)}`);
      return null;
    }),
    admin.from("place_profiles").select("instagram_url").eq("id", placeId).maybeSingle(),
    // MESITA-5069: guests who came back to spend cashback; null when the read fails.
    readCameBack(admin, placeId, paymentsLivemode()).catch((err) => {
      console.error(`[business-web-get-payments] came_back: ${errorMessage(err)}`);
      return null;
    }),
  ]);
  if (limitRes.error) console.error(`[business-web-get-payments] place_credit_limit_info: ${limitRes.error.message}`);
  if (profileRes.error) console.error(`[business-web-get-payments] place_profiles: ${profileRes.error.message}`);
  const credit_limit = limitRes.error || outstanding === null ? null : creditLimitView(limitRes.data, outstanding, currency);
  // MESITA-5134: the read-only package table and the one Prepay flag, by the
  // guest's own rule (moneyState, the pause and the Credits Limit).
  const catalog = catalogLines(currency.toLowerCase(), voucherBonusFrom(cashback));
  const charging = stripeStateOf(account, paymentsLivemode()) === "charging";
  const state = moneyState(settings, { charges_enabled: charging, fee_hold: charging && account?.fee_hold === true }, null);
  const config = await readMoneyConfig(admin);
  const sale = vouchersOnSale(
    state,
    config.buying_paused,
    credit_limit ? { outstandingCents: credit_limit.outstanding_cents, limitCents: credit_limit.limit_cents } : null,
    catalog,
  );
  // MESITA-5300: the place's own room, exactly: what is left under its
  // Credits Limit and how many of each voucher fit (the guest sees words).
  const room = credit_limit ? { outstandingCents: credit_limit.outstanding_cents, limitCents: credit_limit.limit_cents } : null;
  const left = vouchersLeft(room, catalog);
  const stock = left && credit_limit?.limit_cents != null
    ? { room_cents: Math.max(credit_limit.limit_cents - credit_limit.outstanding_cents, 0), left }
    : null;
  // MESITA-5409: the credit lines and the request box.
  const [lineRows, catalogBase] = await Promise.all([
    readPlaceLines(admin, placeId, paymentsLivemode()).catch((err) => {
      console.error(`[business-web-get-payments] place_credit_lines: ${errorMessage(err)}`);
      return null;
    }),
    readCatalog(admin, currency).catch((err) => {
      console.error(`[business-web-get-payments] credit_line_catalog: ${errorMessage(err)}`);
      return null;
    }),
  ]);
  const credit_lines: CreditLineView[] | null = lineRows ? lineViews(lineRows, currency, credit_limit?.outstanding_cents ?? 0) : null;
  const pendingLine = credit_lines?.find((l) => l.state === "pending") ?? null;
  const blocked_by = !canManage(access.role)
    ? "not_owner"
    : !charging
    ? "stripe_not_charging"
    : catalogBase && !catalogBase.supported
    ? "currency_unsupported"
    : pendingLine
    ? "pending_exists"
    : catalogBase?.fx_error?.code ?? (catalogBase ? null : "fx_unavailable");
  const credit_line_catalog = catalogBase
    ? { ...catalogBase, can_request: blocked_by === null, blocked_by, signer: { name: signerName(user.raw?.user_metadata), email: user.email } }
    : null;
  const igRaw = (profileRes.data as { instagram_url?: unknown } | null)?.instagram_url;
  const instagram_url = typeof igRaw === "string" && igRaw.trim() ? igRaw.trim() : null;
  return json({
    ok: true,
    can_edit: canManage(access.role),
    cashback,
    catalog,
    ...sale,
    test_mode: !paymentsLivemode(),
    account: accountView(account),
    settings,
    currency,
    credit_limit,
    credit_lines,
    credit_line_catalog,
    stock,
    instagram_url,
    contract: { ...contract, text: LOYALTY_CARDS_TERMS_TEXT },
    code_set: (codeRows ?? []).length > 0,
    staff_codes: canManage(access.role)
      ? ((codeRows ?? []) as { id: string; name: string; code: string | null }[]).map((r) => ({ id: r.id, name: r.name, code: r.code }))
      : [],
    credits_balance,
    came_back,
    fee: feeView(hold, (invoices ?? []) as FeeInvoiceRow[], Date.now()),
    cash_due: (dueRows ?? []).map((row) => ({
      attempt_id: row.id,
      cash_cents: row.cash_cents,
      credit_cents: row.credit_cents,
      guest_label: row.guest_label,
      created_at: row.created_at,
    })),
  });
});
