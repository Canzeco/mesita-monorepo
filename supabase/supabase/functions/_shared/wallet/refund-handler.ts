// The one refund flow behind admin-payment-refund and
// business-payment-refund (MESITA-5448): read the row, check its Stripe
// mode, run the caller's refusal, refund. Each caller keeps its own door.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { tellPlace } from "../business/place-live.ts";
import { json } from "../core/http.ts";
import { errorMessage } from "../core/errors.ts";
import {
  CREDIT_SPENT_ERROR,
  PAYMENT_COLUMNS,
  paymentNeedsStripe,
  type PaymentRow,
  PURCHASE_COLUMNS,
  type PurchaseRow,
  type RefundResult,
  refundPayment,
  refundPurchase,
} from "./money-admin.ts";
import { purchasesByPaymentIntent } from "./purchase-pi.ts";
import { creditStillOwed, spentShortfall } from "../admin/money-issues.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import type { PlaceRole } from "../business/place-access.ts";
import { CHECKOUT_COPY_DEFAULTS, type CheckoutCopyLang } from "./checkout-copy.ts";
import { readMoneyConfig } from "./money-config.ts";

export type RefundKind = "purchase" | "payment";
export type RefundRow = PurchaseRow & PaymentRow;

export type RefundOptions = {
  /** Business: only this place's rows (the read filters by it and re-checks it). */
  placeId?: string;
  /** Business: a partial refund; admin refunds in full. */
  amountCents?: number;
  /** Admin: Stripe must be configured before the row is read. Business: only
   *  a row that needs Stripe asks, after the row checks. */
  stripeUpFront: boolean;
  /** The 409 error for a row of the other Stripe mode ("That row…" / "This row…"). */
  otherModeError: string;
  /** Admin: the purchase refund re-checks the spent credit under the guest's
   *  wallet lock, before Stripe (MESITA-6199). */
  holdSpentCredit?: boolean;
  /** The caller's refusal for this row (admin credit_spent, business final_payment). */
  refuse: (row: RefundRow) => Promise<Response | null>;
  /** Admin: a throw from the refusal on answers 502 refund_pending_unknown,
   *  logged under this tag. Business lets it throw. */
  catchUnknownAs?: string;
  /** The caller's log line and reply for the refund's result. */
  reply: (result: RefundResult) => Response;
};

export async function handleRefund(
  deps: { admin: SupabaseClient; actor: string },
  input: { kind: RefundKind; id: string },
  options: RefundOptions,
): Promise<Response> {
  const { admin } = deps;
  const { kind, id } = input;
  const key = paymentsStripeKey();
  if (options.stripeUpFront && !key) {
    return json({ ok: false, code: "not_configured", error: "Stripe is not configured" }, 503);
  }
  const livemode = paymentsLivemode();
  const table = kind === "purchase" ? "wallet_purchases" : "wallet_payments";
  let query = admin
    .from(table)
    // Widened to string: the literal union is too complex for the client's types.
    .select((kind === "purchase" ? PURCHASE_COLUMNS : PAYMENT_COLUMNS) as string)
    .eq("id", id);
  if (options.placeId !== undefined) query = query.eq("place_id", options.placeId);
  const { data, error } = await query.maybeSingle();
  if (error) return json({ ok: false, error: `${table}: ${error.message}` }, 500);
  if (!data) return json({ ok: false, code: "gone", error: "No such row" }, 404);
  const row = data as unknown as RefundRow;
  if (options.placeId !== undefined && row.place_id !== options.placeId) {
    return json({ ok: false, code: "gone", error: "No such row" }, 404);
  }
  if (row.livemode !== livemode) {
    return json({ ok: false, code: "not_configured", error: options.otherModeError }, 409);
  }

  const refund = async (): Promise<Response> => {
    const refused = await options.refuse(row);
    if (refused) return refused;
    const stripeDeps = { admin, stripe: key ? stripeClient(key) : null, actor: deps.actor, holdSpentCredit: options.holdSpentCredit === true };
    // An outside bill (MESITA-3545) never needs Stripe: its tip was paid at the table.
    const needsStripe = kind === "purchase" || paymentNeedsStripe(row);
    if (needsStripe && !stripeDeps.stripe) {
      return json({ ok: false, code: "not_configured", error: "Stripe is not configured" }, 503);
    }
    const stripe = stripeDeps.stripe ?? (() => Promise.reject(new Error("stripe not configured")));
    const result: RefundResult = kind === "purchase"
      ? await refundPurchase({ ...stripeDeps, stripe }, row, options.amountCents)
      : await refundPayment({ ...stripeDeps, stripe }, row, options.amountCents);
    // MESITA-5806: the place's open Monitor shows the refund.
    if (result.ok) await tellPlace(admin, kind === "purchase" ? "voucher" : "payment", row.id, row.place_id);
    return options.reply(result);
  };

  if (options.catchUnknownAs === undefined) return await refund();
  try {
    return await refund();
  } catch (e) {
    console.error(options.catchUnknownAs, JSON.stringify({ kind, id, error: errorMessage(e) }));
    return json({ ok: false, code: "refund_pending_unknown", error: `The refund may or may not have gone through: ${errorMessage(e)}. Reload before trying again.` }, 502);
  }
}

// ── admin-payment-refund ────────────────────────────────────────────

/** A purchase whose credit the guest already spent, even in part, is refused:
 *  a full reversal would push the guest's balance below zero. */
export function refuseSpentCredit(admin: SupabaseClient, kind: RefundKind) {
  return async (row: RefundRow): Promise<Response | null> => {
    if (kind === "purchase") {
      // The whole basket refunds together (refundPurchase), so check every row of it.
      const rows = row.stripe_payment_intent_id
        ? await purchasesByPaymentIntent<PurchaseRow>(admin, row.stripe_payment_intent_id, PURCHASE_COLUMNS)
        : [row];
      const ids = (rows.length > 0 ? rows : [row]).map((r) => r.id);
      const { data: entries, error: eErr } = await admin.from("wallet_entries").select("kind, amount_cents").in("purchase_id", ids);
      if (eErr) throw new Error(`wallet_entries: ${eErr.message}`);
      const owed = creditStillOwed((entries ?? []) as { kind: string; amount_cents: number }[]);
      if (owed > 0 && row.consumer_id) {
        const { data: bal, error: bErr } = await admin.rpc("wallet_balance", {
          p_consumer_id: row.consumer_id, p_place_id: row.place_id, p_currency: row.currency, p_livemode: row.livemode,
        });
        if (bErr) throw new Error(`wallet_balance: ${bErr.message}`);
        const b = (Array.isArray(bal) ? bal[0] : bal) as { available_cents: number; pending_cents: number } | null;
        const spent = spentShortfall(owed, b ?? { available_cents: 0, pending_cents: 0 });
        if (spent > 0) {
          return json({
            ok: false,
            code: "credit_spent",
            spent_cents: spent,
            currency: row.currency,
            error: CREDIT_SPENT_ERROR,
          }, 409);
        }
      }
    }
    return null;
  };
}

/** Admin's answer: the whole result; logged only when it refunded. */
export function adminRefundReply(kind: RefundKind, id: string, by: string) {
  return (result: RefundResult): Response => {
    if (!result.ok) {
      const status = result.code === "refund_failed" ? 502 : 409;
      return json(result, status);
    }
    console.log("money_issue_refund", JSON.stringify({ kind, id, by, ...result }));
    return json(result);
  };
}

// ── business-payment-refund ─────────────────────────────────────────

/** MESITA-5558 (Genesis A6): vouchers are not refunded. Only Mesita staff
 *  refund a voucher purchase, to correct an error; the place's owner is
 *  refused before any money row is read. A payment keeps its own rule. The
 *  code `staff_only` is the contract; `sentence` is the configured line in
 *  the caller's language (MESITA-5649), today's English when none is given.
 *  Pure. */
export function refuseOwnerPurchaseRefund(
  kind: RefundKind,
  role: PlaceRole,
  sentence: string = CHECKOUT_COPY_DEFAULTS.staff_refund.en,
): Response | null {
  if (kind !== "purchase" || role === "superadmin") return null;
  return json({ ok: false, code: "staff_only", error: sentence }, 403);
}

export type OwnerRefundInput = {
  placeId: string;
  /** The caller's role on the place, from the server's access check. */
  role: PlaceRole;
  kind: RefundKind;
  id: string;
  amountCents?: number;
  /** The language the refusal sentence is read in. */
  lang: CheckoutCopyLang;
};

/** business-payment-refund past its door (MESITA-5649): the staff-only
 *  refusal first, its sentence from money_config.checkout_copy, then the one
 *  refund flow. The refusal reads configuration only: no money row, no
 *  Stripe call, no write. */
export async function handleOwnerRefund(
  deps: { admin: SupabaseClient; actor: string },
  input: OwnerRefundInput,
): Promise<Response> {
  const { admin, actor } = deps;
  const { placeId, role, kind, id } = input;
  if (refuseOwnerPurchaseRefund(kind, role)) {
    const copy = (await readMoneyConfig(admin)).checkout_copy;
    console.log("money_refund_owner", JSON.stringify({ kind, id, place_id: placeId, actor, ok: false, code: "staff_only" }));
    return refuseOwnerPurchaseRefund(kind, role, copy.staff_refund[input.lang])!;
  }
  return await handleRefund({ admin, actor }, { kind, id }, {
    placeId,
    amountCents: input.amountCents,
    stripeUpFront: false,
    otherModeError: "This row belongs to the other Stripe mode",
    refuse: refuseSignedBill(admin, kind, id),
    reply: ownerRefundReply(kind, id, placeId, actor),
  });
}

/** MESITA-3843: a guest's bill the waiter signed is final in Mesita
 *  (MESITA-5452: a paid bill). */
export function refuseSignedBill(admin: SupabaseClient, kind: RefundKind, id: string) {
  return async (): Promise<Response | null> => {
    if (kind === "payment") {
      const { data: link } = await admin.from("wallet_payments").select("bill_id").eq("id", id).maybeSingle();
      const billId = (link as { bill_id: string | null } | null)?.bill_id ?? null;
      if (billId) {
        const { data: bill } = await admin.from("pay_bills").select("status").eq("id", billId).maybeSingle();
        const t = bill as { status: string } | null;
        if (t?.status === "paid") {
          return json({ ok: false, code: "final_payment", error: "Signed payments can't be undone." }, 409);
        }
      }
    }
    return null;
  };
}

/** The owner's answer: every outcome logged, the error shaped. */
export function ownerRefundReply(kind: RefundKind, id: string, placeId: string, actor: string) {
  return (res: RefundResult): Response => {
    console.log(
      "money_refund_owner",
      JSON.stringify({ kind, id, place_id: placeId, actor, ok: res.ok, ...(res.ok ? {} : { code: res.code }) }),
    );
    if (!res.ok) {
      const status = res.code === "refund_failed" ? 502 : 409;
      return json({ ok: false, code: res.code, stripe_code: res.stripe_code ?? null, error: res.error }, status);
    }
    return json(res);
  };
}
