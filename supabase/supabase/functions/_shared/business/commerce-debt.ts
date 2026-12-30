// Paying what an ended Merchant account owes Mesita (MESITA-7128): the one
// start of its Stripe Checkout, the transfer staff record, and the debt as a
// screen reads it. Dark behind the `commerce_terminate` flag; what Stripe says
// afterwards is commerce-debt-sync.ts, which never reads the flag.
//
// startDebtCheckout is the door for whoever pays: the owner
// (business-commerce-debt-start) and, with paidBy "guarantor", the person who
// answers for the place. The caller proves who they are; the database checks
// the owner again. The amount is always the database's, under the place's
// money lock and after a debt sync: the whole debt, a late charge when one is
// set, and the fee that leaves both whole after Stripe takes its price.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { runInBackground } from "../core/background.ts";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { isAllowedReturnUrl, paymentsLivemode, paymentsStripeKey, type StripeCall, stripeClient } from "../integrations/stripe/stripe.ts";
import { isUuid } from "../places/place-id.ts";
import { CHECKOUT_BRANDING, checkoutImages } from "../integrations/stripe/checkout-look.ts";
import { sendRefundNotices } from "../refunds/refund-notices.ts";
import { MIN_CHARGE_CENTS, toStripeAmount } from "../wallet/money.ts";
import { COMMERCE_DEBT_KIND, endCheckout, releaseDebtPayment, syncDebtPayment } from "./commerce-debt-sync.ts";
import { TERMINATE_OFF, terminateOn } from "./commerce-terminate.ts";
import type { ConsoleLanguage } from "./console-language.ts";
import { fxStore, usdRate } from "./fx.ts";

const CHECKOUT_TTL_SEC = 31 * 60;
/** Another tap is between its row and Stripe's answer: asked again. */
const TURNS = 6;
const IN_PROGRESS_WAIT_MS = 700;

/** What each refusal answers, in the caller's words. */
const REFUSALS: Record<string, [number, string]> = {
  bad_request: [400, "Bad request"],
  return_url_invalid: [400, "return_url is not a Mesita address"],
  reference_required: [400, "Write the transfer's reference"],
  note_required: [400, "Write a note saying how you saw the money"],
  owner_only: [403, "Only the place's owner can do this"],
  not_available: [404, TERMINATE_OFF.error],
  no_account: [404, "This place has no such Merchant account"],
  not_ended: [409, "This Merchant account is open, so it owes nothing yet"],
  other_mode: [409, "This account is in Stripe's other mode"],
  already_paid: [409, "This debt is already paid"],
  payment_in_review: [409, "Mesita is checking a payment for this debt. Nothing more to pay now"],
  payment_open: [409, "A card payment for this debt is open. Try again in a minute"],
  in_progress: [409, "The payment is already opening. Try again in a moment"],
  amount_mismatch: [409, "That is not what the place owes"],
  below_minimum: [409, "This debt is too small to pay by card. Ask Mesita"],
  above_maximum: [409, "This debt is too big for one card payment. Ask Mesita"],
  fee_not_set: [409, "Card payment isn't available here yet. Ask Mesita"],
  fx_unavailable: [503, "Today's exchange rate isn't in yet. Try again later"],
  stripe_unavailable: [503, "Payments are unavailable right now"],
  checkout_failed: [502, "Couldn't open the payment. Try again."],
};

/** The same refusals as staff read them in Admin, which says Partner account
 *  (MESITA-8171); Mesita Business still says Merchant account. */
const STAFF_SENTENCES: Record<string, string> = {
  no_account: "This place has no such Partner account",
  not_ended: "This Partner account is open, so it owes nothing yet",
};

export function debtRefusal(code: string, extra: Record<string, unknown> = {}, staff = false): Response {
  const [status, error] = REFUSALS[code] ?? [409, "That did not go through. Try again"];
  return json({ ...extra, ok: false, code, error: (staff && STAFF_SENTENCES[code]) || error }, status);
}

/** A commerce_debt_payments row as its functions answer it. */
type DebtPayment = {
  id: string;
  paid_by: "owner" | "guarantor" | "transfer";
  status: "open" | "expired" | "clearing" | "settled" | "needs_review" | "refunded" | "disputed";
  review_reason: string | null;
  debt_cents: number;
  fee_cents: number;
  late_cents: number;
  total_cents: number;
  currency: string;
  livemode: boolean;
  stripe_checkout_session_id: string | null;
  dispute_status: string | null;
  refunded_cents: number;
  available_on: string | null;
  settled_currency: string | null;
  settled_cents: number | null;
  stripe_fee_cents: number | null;
  short_cents: number | null;
  note: string | null;
  reference: string | null;
  paid_at: string | null;
  settled_at: string | null;
};

type Universe = { stripe: StripeCall; livemode: boolean };
/** Mesita's own account in the payments universe, or null with no key. */
function paymentsUniverse(): Universe | null {
  const key = paymentsStripeKey();
  return key ? { stripe: stripeClient(key), livemode: paymentsLivemode() } : null;
}

const minCents = (currency: string) => MIN_CHARGE_CENTS[currency.toLowerCase()] ?? 0;

/** Brings today's rate in, so the database can turn Stripe's fixed US$ part
 *  into the debt's currency. A rate that cannot be had is the database's
 *  fx_unavailable, never a guess. */
async function refreshRate(admin: SupabaseClient, currency: string): Promise<void> {
  const rate = await usdRate(fxStore(admin), currency);
  if (!rate.ok) console.error("[commerce-debt] rate", JSON.stringify({ currency, code: rate.code }));
}

// ── The debt as a screen reads it ──────────────────────────────────────────

export type DebtView = {
  /** A card payment of it now; null when it is paid or cannot be paid by card. */
  quote: { fee_cents: number; late_cents: number; total_cents: number } | null;
  /** Why no card payment, as its code: fee_not_set, payment_in_review… */
  blocked: string | null;
  payment: Pick<DebtPayment, "paid_by" | "status" | "total_cents" | "available_on" | "paid_at" | "settled_at"> | null;
};

/** What staff read besides: how the payment stands at Stripe. */
export type AdminDebtPayment =
  & NonNullable<DebtView["payment"]>
  & Pick<
    DebtPayment,
    | "debt_cents" | "fee_cents" | "late_cents" | "review_reason" | "dispute_status" | "refunded_cents" | "settled_currency" | "settled_cents"
    | "stripe_fee_cents" | "short_cents" | "note" | "reference"
  >;

type DebtState = { quote: Record<string, unknown> | null; payment: DebtPayment | null; status: string; currency: string; owed_cents: number };

async function readState(admin: SupabaseClient, accountId: string, currency: string): Promise<DebtState | null> {
  const { data, error } = await admin.rpc("commerce_debt_state", { p_commerce_account_id: accountId, p_min_cents: minCents(currency) });
  if (error) throw new Error(`commerce_debt_state: ${error.message}`);
  const raw = (data ?? {}) as Record<string, unknown>;
  return raw.ok === true ? raw as unknown as DebtState : null;
}

/** commerce_debt_state as the restaurant reads it: no review reason, no Stripe
 *  figures, and a payment that never was is none. Pure. */
export function debtView(s: Pick<DebtState, "quote" | "payment">): DebtView {
  const p = s.payment;
  const inReview = p?.status === "needs_review";
  const q = s.quote?.ok === true && !inReview ? s.quote : null;
  return {
    quote: q ? { fee_cents: Number(q.fee_cents), late_cents: Number(q.late_cents), total_cents: Number(q.total_cents) } : null,
    blocked: inReview ? "payment_in_review" : s.quote && !q ? String(s.quote.code ?? "fee_not_set") : null,
    payment: p && p.status !== "expired" && p.status !== "open"
      ? { paid_by: p.paid_by, status: p.status, total_cents: Number(p.total_cents), available_on: p.available_on, paid_at: p.paid_at, settled_at: p.settled_at }
      : null,
  };
}

/** The debt on Commerce. An open Checkout is read at Stripe first, so the
 *  person who comes back from it sees their payment at once. */
export async function readDebt(
  admin: SupabaseClient,
  account: { commerce_account_id: string; status: string; currency: string },
  universe: Universe | null = paymentsUniverse(),
): Promise<DebtView | null> {
  const { commerce_account_id: id, currency } = account;
  if (account.status === "payment_due" || account.status === "in_collection") await refreshRate(admin, currency);
  let state = await readState(admin, id, currency);
  const open = state?.payment?.status === "open" ? state.payment : null;
  if (open?.stripe_checkout_session_id && universe && open.livemode === universe.livemode) {
    try {
      if ((await syncDebtPayment(admin, universe.stripe, open))?.changed) state = await readState(admin, id, currency);
    } catch (err) {
      console.error("[commerce-debt] read_sync", JSON.stringify({ payment_id: open.id, error: errorMessage(err) }));
    }
  }
  return state ? debtView(state) : null;
}

/** The payment that stands, as Admin reads it: null for none. */
export async function readAdminDebtPayment(admin: SupabaseClient, accountId: string, currency: string): Promise<AdminDebtPayment | null> {
  const p = (await readState(admin, accountId, currency))?.payment;
  if (!p || p.status === "expired") return null;
  const { id: _id, currency: _c, livemode: _l, stripe_checkout_session_id: _s, ...rest } = p;
  const shown: AdminDebtPayment = {
    paid_by: rest.paid_by, status: rest.status, total_cents: rest.total_cents, available_on: rest.available_on, paid_at: rest.paid_at,
    settled_at: rest.settled_at, debt_cents: rest.debt_cents, fee_cents: rest.fee_cents, late_cents: rest.late_cents,
    review_reason: rest.review_reason, dispute_status: rest.dispute_status, refunded_cents: rest.refunded_cents,
    settled_currency: rest.settled_currency, settled_cents: rest.settled_cents, stripe_fee_cents: rest.stripe_fee_cents,
    short_cents: rest.short_cents, note: rest.note, reference: rest.reference,
  };
  return shown;
}

// ── The Checkout ───────────────────────────────────────────────────────────

const LINES: Record<ConsoleLanguage, { debt: string; fee: string; late: string }> = {
  "en": { debt: "Credit owed to your guests", fee: "Card payment fee", late: "Late charge" },
  "es-MX": { debt: "Crédito que debes a tus clientes", fee: "Comisión por pago con tarjeta", late: "Cargo por pago tardío" },
};

/** The Checkout's parameters: the debt, the fee and a late charge as their own
 *  lines, in the debt's currency only. Pure. */
function debtCheckoutParams(a: {
  payment: Pick<DebtPayment, "id" | "debt_cents" | "fee_cents" | "late_cents" | "currency">;
  accountId: string;
  placeId: string;
  placeName: string;
  /** MESITA-7563: the place's first photo, the debt line's picture. */
  photo?: string | null;
  email: string | null;
  returnUrl: string;
  nowSec: number;
  lang: ConsoleLanguage;
}): Record<string, unknown> {
  const { payment: p } = a;
  const words = LINES[a.lang];
  const line = (name: string, cents: number, images?: string[]) => ({
    quantity: 1,
    price_data: { currency: p.currency, unit_amount: toStripeAmount(cents, p.currency), product_data: { name: name.slice(0, 250), ...(images ? { images } : {}) } },
  });
  const metadata = { mesita_kind: COMMERCE_DEBT_KIND, payment_id: p.id, commerce_account_id: a.accountId, place_id: a.placeId };
  return {
    mode: "payment",
    payment_method_types: ["card"],
    // Stripe may not show the total in another currency: the debt is owed in this one.
    adaptive_pricing: { enabled: false },
    ...(a.email ? { customer_email: a.email } : {}),
    client_reference_id: p.id,
    success_url: a.returnUrl,
    cancel_url: a.returnUrl,
    expires_at: a.nowSec + CHECKOUT_TTL_SEC,
    metadata,
    branding_settings: CHECKOUT_BRANDING,
    line_items: [
      line(`${words.debt} · ${a.placeName}`, p.debt_cents, checkoutImages(a.photo)),
      ...(p.fee_cents > 0 ? [line(words.fee, p.fee_cents)] : []),
      ...(p.late_cents > 0 ? [line(words.late, p.late_cents)] : []),
    ],
    payment_intent_data: { metadata },
  };
}

type DebtPayer = {
  paidBy: "owner" | "guarantor";
  /** The payer's account. A guarantor may have none. */
  payerId: string | null;
  email: string | null;
};

type Deps = { universe?: Universe | null; now?: () => number; wait?: (ms: number) => Promise<void> };

/** Opens the Checkout that pays an ended account's whole debt, or answers the
 *  one this person already has open. The caller proved who `payer` is and, for
 *  a guarantor, that they answer for this account.
 *  200 { ok, url, resumed, payment_id, debt_cents, fee_cents, late_cents,
 *  total_cents, currency }, or a refusal of REFUSALS. */
export async function startDebtCheckout(
  admin: SupabaseClient,
  input: { placeId: unknown; accountId: unknown; returnUrl: unknown; lang: ConsoleLanguage },
  payer: DebtPayer,
  source: string,
  deps: Deps = {},
): Promise<Response> {
  const { placeId, accountId, returnUrl, lang } = input;
  if (!(await terminateOn(admin))) return json(TERMINATE_OFF, 404);
  if (!isUuid(placeId) || !isUuid(accountId)) return debtRefusal("bad_request");
  if (typeof returnUrl !== "string" || !isAllowedReturnUrl(returnUrl)) return debtRefusal("return_url_invalid");
  const universe = deps.universe === undefined ? paymentsUniverse() : deps.universe;
  if (!universe) return debtRefusal("stripe_unavailable");
  const { stripe, livemode } = universe;
  const now = deps.now ?? Date.now;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  const { data: row, error } = await admin.from("commerce_accounts").select("owed_currency, places(name, photos)")
    .eq("id", accountId).eq("place_id", placeId).maybeSingle();
  if (error) throw new Error(`commerce_accounts: ${error.message}`);
  if (!row) return debtRefusal("no_account");
  const { owed_currency, places } = row as unknown as { owed_currency: string | null; places: { name: string | null; photos?: string[] | null } | null };
  const currency = owed_currency ?? "";
  if (currency) await refreshRate(admin, currency);

  for (let turn = 0; turn < TURNS; turn++) {
    const { data, error: openErr } = await admin.rpc("commerce_debt_payment_open", {
      p_place_id: placeId,
      p_commerce_account_id: accountId,
      p_paid_by: payer.paidBy,
      p_payer_id: payer.payerId,
      p_livemode: livemode,
      p_min_cents: minCents(currency),
    });
    if (openErr) throw new Error(`commerce_debt_payment_open: ${openErr.message}`);
    const res = (data ?? {}) as { ok?: boolean; code?: string; result?: string; payment?: DebtPayment };
    if (res.ok !== true || !res.payment) {
      if (res.code === "in_progress" && turn < TURNS - 1) {
        await wait(IN_PROGRESS_WAIT_MS);
        continue;
      }
      return debtRefusal(String(res.code ?? "bad_request"));
    }
    const p = res.payment;
    const answer = (url: unknown, resumed: boolean) =>
      json({
        ok: true,
        url,
        resumed,
        payment_id: p.id,
        debt_cents: p.debt_cents,
        fee_cents: p.fee_cents,
        late_cents: p.late_cents,
        total_cents: p.total_cents,
        currency: p.currency.toUpperCase(),
      });

    if (res.result !== "opened") {
      // A Checkout is already open: hand it back, or end it. Either way what
      // Stripe says of it is written before anything new opens.
      const sessionId = p.stripe_checkout_session_id!;
      if (res.result === "resume") {
        const session = await stripe("GET", `checkout/sessions/${encodeURIComponent(sessionId)}`);
        if (session.status === "open" && typeof session.url === "string") return answer(session.url, true);
      } else await endCheckout(stripe, sessionId);
      await syncDebtPayment(admin, stripe, p);
      continue;
    }

    try {
      const session = await stripe(
        "POST",
        "checkout/sessions",
        debtCheckoutParams({
          payment: p,
          accountId,
          placeId,
          placeName: places?.name?.trim() || "Mesita",
          photo: places?.photos?.[0] ?? null,
          email: payer.email,
          returnUrl,
          nowSec: Math.floor(now() / 1000),
          lang,
        }),
        { idempotencyKey: `commerce-debt:${p.id}` },
      );
      const sessionId = String(session.id ?? "");
      const { data: named, error: nameErr } = await admin.rpc("commerce_debt_payment_session", { p_payment_id: p.id, p_session_id: sessionId });
      if (!nameErr && named === true && typeof session.url === "string") {
        console.log(`[${source}]`, JSON.stringify({ payment_id: p.id, commerce_account_id: accountId, paid_by: payer.paidBy, total_cents: p.total_cents }));
        return answer(session.url, false);
      }
      // Nobody is sent to a Checkout its row does not name.
      console.error(`[${source}] session_not_named`, JSON.stringify({ payment_id: p.id, error: nameErr?.message ?? null }));
      await endCheckout(stripe, sessionId);
    } catch (err) {
      console.error(`[${source}] checkout_failed`, JSON.stringify({ payment_id: p.id, error: errorMessage(err) }));
    }
    await releaseDebtPayment(admin, p.id);
    return debtRefusal("checkout_failed");
  }
  return debtRefusal("in_progress");
}

// ── A transfer outside Stripe ──────────────────────────────────────────────

type TransferResult = { place_id: string; commerce_account_id: string; amount_cents: number; reference: string; note: string; already: boolean };

/** Records a debt paid by bank transfer. Staff only, and only the caller
 *  proves it. An open Checkout is ended first, so the debt is never paid
 *  twice; one Stripe already took stands and the transfer is refused. */
export async function recordDebtTransfer(
  admin: SupabaseClient,
  by: string,
  input: Record<string, unknown>,
  deps: Pick<Deps, "universe"> = {},
): Promise<{ ok: true; result: TransferResult } | { ok: false; response: Response }> {
  const refuse = (code: string, extra?: Record<string, unknown>) => ({ ok: false as const, response: debtRefusal(code, extra, true) });
  const { place_id: placeId, commerce_account_id: accountId, amount_cents: amount } = input;
  if (!isUuid(placeId) || !isUuid(accountId) || !Number.isSafeInteger(amount) || (amount as number) <= 0) return refuse("bad_request");
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const [reference, note] = [text(input.reference), text(input.note)];
  const universe = deps.universe === undefined ? paymentsUniverse() : deps.universe;
  for (let turn = 0; turn < 2; turn++) {
    const { data, error } = await admin.rpc("commerce_debt_transfer_record", {
      p_place_id: placeId,
      p_commerce_account_id: accountId,
      p_amount_cents: amount,
      p_reference: reference,
      p_note: note,
      p_livemode: universe?.livemode ?? paymentsLivemode(),
      p_by: by,
    });
    if (error) throw new Error(`commerce_debt_transfer_record: ${error.message}`);
    const res = (data ?? {}) as { ok?: boolean; code?: string; already?: boolean; owed_cents?: number; currency?: string; payment?: DebtPayment };
    if (res.ok === true) {
      // MESITA-7131: the guests hear that the restaurant paid.
      runInBackground(sendRefundNotices(admin, { commerceAccountId: accountId }));
      return { ok: true, result: { place_id: placeId, commerce_account_id: accountId, amount_cents: amount as number, reference, note, already: res.already === true } };
    }
    const open = res.code === "payment_open" ? res.payment : null;
    if (open?.stripe_checkout_session_id && universe && turn === 0) {
      await endCheckout(universe.stripe, open.stripe_checkout_session_id);
      await syncDebtPayment(admin, universe.stripe, open);
      continue;
    }
    return refuse(
      String(res.code ?? "bad_request"),
      res.code === "amount_mismatch" ? { owed_cents: res.owed_cents, currency: String(res.currency ?? "").toUpperCase() } : {},
    );
  }
  return refuse("payment_open");
}
