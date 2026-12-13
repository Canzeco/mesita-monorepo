// The partner's commission (MESITA-5768; Genesis I1, I3, point 20): when a
// purchase paid with a partner code settles, the partner is owed
// PARTNER_COMMISSION_PERCENT of what Stripe charged, and one Stripe transfer
// moves it from Mesita's account to the partner's connected account.
//
// Separate charges and transfers: the place pays Mesita in full on Mesita's
// own account; the commission is a transfer from that balance, linked to the
// payment by `source_transaction` (it draws on that charge's funds) and
// named by `transfer_group` and metadata. One commission row per purchase
// (partner_commissions_one_per_purchase), one transfer per row.
//
//   recordCommission   one partner_commissions row for a purchase that
//                      carries a code: amount_paid_cents = what the charge
//                      put in Mesita's balance (read from Stripe, never from
//                      a client), commission_cents = 50% of it rounded half
//                      up, status pending. A second call finds the row and
//                      writes nothing.
//   sendCommission     pending → transferred: one transfer under the key
//                      partner-commission-<row id>. Before it asks Stripe
//                      for a transfer it looks for one already made for the
//                      row (its transfer_group), so a run past Stripe's 24 h
//                      key window still makes one transfer; then it reads
//                      the charge again, so a part refunded before the
//                      transfer (a place's plan that could not start) is
//                      left out. pending → void when the purchase was
//                      refunded before any transfer.
//
// The currency is the charge's balance transaction's, not the charge's: a
// transfer with `source_transaction` must be in the currency the charge
// settled in (Stripe), and Mesita's account (MX) may settle a USD charge in
// MXN. The amount is that balance transaction's gross, in the ledger's
// hundredths (wallet/money.ts converts at the Stripe boundary).
//   commissionStep     what each settle path calls: record if missing, then
//                      send, wait or void by where the purchase stands.
//                      Never throws; a failure is logged and left pending.
//   syncPartnerCommissions
//                      cron-partner-transfers-sync (every 5 minutes): records
//                      what a settle path missed and retries every pending
//                      row.
//
// When the transfer is made (purchaseStage): a Premier purchase once its days
// are granted; a place-creation payment once the place is created and the
// plan bought with it is granted or refunded (50% of what was kept). A
// place-creation payment that refunds because the create failed voids its
// commission before any transfer. A partner whose account is not ready (no
// account in this Stripe mode, payouts not ready, or left the program) keeps
// the row pending until it is.
//
// Refunds and disputes (MESITA-5786, "Taking it back" below): a pending
// commission is voided; a transferred one is reversed on Stripe, and what the
// partner's balance does not cover is owed and comes off their next
// commissions (partner_commission_net nets it before each transfer). Every
// money move holds the row's lease (working_until), so a webhook, a settle
// path and the cron never post twice for one row.
//
// Everything is behind genesis_partners: off, nothing is recorded and no
// transfer is made, even for a row that carries a code (the pending rows
// wait). Taking a commission back is not: a transfer made is money either way,
// so the cron's take-back step runs with the flag off too (MESITA-5935).
//
// MESITA-5935: a refund or a dispute writes what is due back
// (taken_back_cents) before it asks for the row's lease, so one that finds
// the row busy still leaves it for the holder or the cron; a pending row
// with a take-back reads void. The transfer's idempotency key names the
// destination account and the amount, so a partner's new Stripe account is
// paid on the next run. A pending commission of a partner who left the
// program stays pending (it is theirs) and shows in Admin › Money issues
// (partner_commission_held), as does a debt in a currency none of the
// partner's later commissions is in (partner_debt_other_currency).
//
// MESITA-5950: a commission restated below its take-back clamps the
// take-back in the same write (clampTakeBack); only Stripe's balance
// refusal codes make a refused reversal owed_back (any other 4xx is logged
// at error level and retried, never the partner's debt); one sweep run
// stops starting rows at SWEEP_BUDGET_MS and the next run continues.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagOn } from "../core/flags.ts";
import { errorMessage } from "../core/errors.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { fromStripeAmount, toStripeAmount } from "../wallet/money.ts";
import { PARTNER_COMMISSION_PERCENT } from "./code.ts";
import type { PartnerCommissionStatus, PartnerPurchaseKind } from "./admin.ts";

// ── The numbers ────────────────────────────────────────────────────────────

/** PARTNER_COMMISSION_PERCENT of what was paid, in minor units, rounded half
 *  up. 89910 → 44955, 900 → 450, 900000 → 450000. Pure. */
export function commissionCents(paidCents: number): number {
  if (!Number.isSafeInteger(paidCents) || paidCents <= 0) return 0;
  return Math.floor((paidCents * PARTNER_COMMISSION_PERCENT + 50) / 100);
}

/** A commission's transfer_group: one transfer per commission row, found by
 *  it before any new transfer is asked for. */
export const transferKey = (commissionId: string) => `partner-commission-${commissionId}`;

/** The Stripe idempotency key of a commission's transfer request
 *  (MESITA-5935): the row, the destination account and the amount. A
 *  partner whose Stripe account changed, or a commission restated before its
 *  transfer, asks under a new key, so Stripe never answers idempotency_error
 *  for the old parameters' 24 hours. Two transfers for one row are still
 *  impossible: the transfer is made under the row's lease, after the
 *  transfer_group lookup finds any transfer already made. */
export const transferIdempotencyKey = (commissionId: string, destination: string, cents: number) =>
  `partner-commission-${commissionId}-${destination}-${cents}`;

// ── The rows ───────────────────────────────────────────────────────────────

export type CommissionRow = {
  id: string;
  partner_id: string;
  code: string;
  purchase_kind: PartnerPurchaseKind;
  purchase_id: string;
  amount_paid_cents: number;
  commission_cents: number;
  currency: string;
  livemode: boolean;
  stripe_charge_id: string | null;
  stripe_transfer_id: string | null;
  status: PartnerCommissionStatus;
  created_at: string;
  /** MESITA-5786: what a refund or a dispute took back of this commission,
   *  and how (reversed on Stripe, or owed and recovered from later ones). */
  taken_back_cents: number;
  reversed_cents: number;
  owed_back_cents: number;
  recovered_cents: number;
  /** The debt taken out of this commission before its transfer; null until
   *  its transfer is first tried. */
  netted_cents: number | null;
  working_until: string | null;
  /** When the take-back first settled in full (reversed or owed back);
   *  written once (MESITA-5935). */
  reversed_at?: string | null;
};

export const COMMISSION_COLUMNS =
  "id, partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency, livemode, stripe_charge_id, stripe_transfer_id, status, created_at, taken_back_cents, reversed_cents, owed_back_cents, recovered_cents, netted_cents, working_until, reversed_at";

/** A purchase as the commission reads it: the same shape for both tables. */
export type CommissionPurchase = {
  kind: PartnerPurchaseKind;
  id: string;
  partner_code: string | null;
  livemode: boolean;
  payment_intent_id: string | null;
  charge_id: string | null;
  /** The purchase's own status, as read now. */
  status: string;
  /** A place-creation payment's plan_status (none for Premier). */
  plan_status: string | null;
  /** MESITA-6698: the part of the charge that is not Premier (an add's
   *  place line, US$10), in the charge's own Stripe units. It never earns a
   *  commission. 0 or absent for a Premier purchase. */
  excluded_amount?: number;
};

/** A premier_refill_purchases row → CommissionPurchase. */
export function fromRefillPurchase(p: {
  id: string;
  partner_code?: string | null;
  livemode: boolean;
  stripe_payment_intent_id: string | null;
  status: string;
}): CommissionPurchase {
  return {
    kind: "premier",
    id: p.id,
    partner_code: p.partner_code ?? null,
    livemode: p.livemode,
    payment_intent_id: p.stripe_payment_intent_id,
    charge_id: null,
    status: p.status,
    plan_status: null,
  };
}

/** A place_creation_payments row → CommissionPurchase. */
export function fromPlaceCreate(p: {
  id: string;
  partner_code?: string | null;
  livemode: boolean;
  payment_intent_id: string | null;
  stripe_charge_id: string | null;
  status: string;
  plan_status?: string | null;
  place_amount_cents?: number | null;
  amount_cents?: number | null;
}): CommissionPurchase {
  return {
    // MESITA-6698: adding a place pays the referrer nothing; only the
    // Premier part of the charge is commissioned. A row with no split (an
    // older row that stored the total as the place) excludes it all.
    excluded_amount: toStripeAmount(p.place_amount_cents ?? p.amount_cents ?? 0, PLACE_CREATE_CHARGE_CURRENCY),
    kind: "place_create",
    id: p.id,
    partner_code: p.partner_code ?? null,
    livemode: p.livemode,
    payment_intent_id: p.payment_intent_id,
    charge_id: p.stripe_charge_id,
    status: p.status,
    plan_status: p.plan_status ?? null,
  };
}

const REFILL_TABLE = "premier_refill_purchases";
const REFILL_COLUMNS = "id, partner_code, livemode, stripe_payment_intent_id, status";
const PLACE_TABLE = "place_creation_payments";
const PLACE_COLUMNS = "id, partner_code, livemode, payment_intent_id, stripe_charge_id, status, plan_status, place_amount_cents, amount_cents";
/** The currency an add charges in (place-create-payment.ts PLACE_CREATE_CURRENCY). */
const PLACE_CREATE_CHARGE_CURRENCY = "usd";

/** Where a purchase stands for its commission. Pure.
 *    due   the purchase is final: the transfer is made
 *    wait  paid, the thing bought not given yet: record, do not transfer
 *    void  refunded, refused, disputed or never paid: nothing is due
 *  A created place whose plan is still starting (pending) or being refunded
 *  (refund_pending) waits: the plan's part may yet go back to the payer. */
export type PurchaseStage = "due" | "wait" | "void";
export function purchaseStage(kind: PartnerPurchaseKind, status: string, planStatus: string | null = null): PurchaseStage {
  if (kind === "premier") {
    if (status === "granted") return "due";
    if (status === "open" || status === "paid") return "wait";
    return "void"; // expired, refunded, refund_needed, disputed
  }
  if (status === "created") {
    if (planStatus === "pending" || planStatus === "refund_pending") return "wait";
    if (planStatus === "disputed") return "void";
    return "due"; // none, granted, refunded (the kept part)
  }
  if (status === "open" || status === "paid" || status === "creating") return "wait";
  return "void"; // expired, refund_pending, refunded, disputed
}

/** One structured log line per event: `[partner-commission] <event> {json}`. */
function logEvent(event: string, fields: Record<string, unknown>, level: "log" | "error" = "log"): void {
  console[level](`[partner-commission] ${event}`, JSON.stringify(fields));
}

async function readCommission(admin: SupabaseClient, kind: PartnerPurchaseKind, purchaseId: string): Promise<CommissionRow | null> {
  const { data, error } = await admin
    .from("partner_commissions")
    .select(COMMISSION_COLUMNS)
    .eq("purchase_kind", kind)
    .eq("purchase_id", purchaseId)
    .maybeSingle();
  if (error) throw new Error(`partner_commissions read: ${error.message}`);
  return (data as CommissionRow | null) ?? null;
}

// ── What Stripe charged ────────────────────────────────────────────────────

/** What a charge put in Mesita's balance and kept: `amountCents` in the
 *  ledger's hundredths, in `currency`, the charge's settlement currency. */
export type ChargeFacts = { chargeId: string; amountCents: number; currency: string };

/** A charge (its balance_transaction expanded) → ChargeFacts. The amount is
 *  the balance transaction's gross, less the part refunded and less
 *  `excluded` (the part that is not Premier, in the charge's own units;
 *  MESITA-6698), pro rata in the settlement currency. A refund comes off the
 *  Premier part first (an add refunds its plan's part). The gross, never the
 *  net: Stripe's fee comes out of Mesita's half. Throws when the charge is
 *  not paid or has no balance transaction yet (the cron tries again). Pure. */
export function factsOfCharge(ch: Record<string, unknown>, excluded = 0): ChargeFacts {
  const chargeId = typeof ch.id === "string" ? ch.id : "";
  if (!chargeId || ch.paid !== true || ch.status !== "succeeded") throw new Error(`charge ${chargeId} is not paid`);
  const charged = Number(ch.amount_captured ?? ch.amount);
  const refunded = Number(ch.amount_refunded ?? 0);
  if (!Number.isSafeInteger(charged) || charged <= 0 || !Number.isSafeInteger(refunded)) throw new Error(`charge ${chargeId}: no amount`);
  const bt = ch.balance_transaction;
  if (!bt || typeof bt !== "object") throw new Error(`charge ${chargeId}: no balance transaction yet`);
  const btAmount = Number((bt as Record<string, unknown>).amount);
  const currency = String((bt as Record<string, unknown>).currency ?? "").toLowerCase();
  if (!Number.isSafeInteger(btAmount) || btAmount <= 0 || !/^[a-z]{3}$/.test(currency)) {
    throw new Error(`charge ${chargeId}: balance transaction ${btAmount} ${currency}`);
  }
  const settled = fromStripeAmount(btAmount, currency);
  const earning = Math.max(0, charged - refunded - Math.max(0, excluded));
  const kept = earning >= charged ? settled : earning <= 0 ? 0 : Math.round((settled * earning) / charged);
  return { chargeId, amountCents: kept, currency };
}

const EXPAND_BALANCE = { expand: ["balance_transaction"] };

/** The charge that paid the purchase, as Stripe says it now. Throws when
 *  Stripe does not say paid. */
export async function chargeFacts(stripe: StripeCall, p: CommissionPurchase): Promise<ChargeFacts> {
  if (p.payment_intent_id) {
    const pi = await stripe("GET", `payment_intents/${encodeURIComponent(p.payment_intent_id)}`, {
      expand: ["latest_charge.balance_transaction"],
    });
    if (pi.status !== "succeeded") throw new Error(`payment_intent ${p.payment_intent_id} is ${String(pi.status)}`);
    const latest = pi.latest_charge;
    if (latest && typeof latest === "object") return factsOfCharge(latest as Record<string, unknown>, p.excluded_amount ?? 0);
    const chargeId = typeof latest === "string" ? latest : p.charge_id;
    if (!chargeId) throw new Error(`payment_intent ${p.payment_intent_id}: no charge`);
    return factsOfCharge(await stripe("GET", `charges/${encodeURIComponent(chargeId)}`, EXPAND_BALANCE), p.excluded_amount ?? 0);
  }
  if (p.charge_id) return factsOfCharge(await stripe("GET", `charges/${encodeURIComponent(p.charge_id)}`, EXPAND_BALANCE), p.excluded_amount ?? 0);
  throw new Error("no payment to read");
}

// ── Record ─────────────────────────────────────────────────────────────────

/** The purchase's commission row, written once. Null when the purchase
 *  carries no code (nothing is written). The partner is the code's; the
 *  amount is what Stripe charged. A second call (or a racing runner) finds
 *  the row the first wrote: the unique key on the purchase keeps one.
 *  Throws on a failed read, Stripe call or write. Does not read the flag:
 *  commissionStep does. */
export async function recordCommission(
  admin: SupabaseClient,
  stripe: StripeCall,
  p: CommissionPurchase,
): Promise<CommissionRow | null> {
  if (!p.partner_code) return null;
  const existing = await readCommission(admin, p.kind, p.id);
  if (existing) return existing;

  const { data: codeRow, error: codeErr } = await admin
    .from("partner_codes")
    .select("partner_id, code")
    .eq("code", p.partner_code)
    .maybeSingle();
  if (codeErr) throw new Error(`partner_codes read: ${codeErr.message}`);
  const partnerId = (codeRow as { partner_id?: string } | null)?.partner_id;
  if (!partnerId) {
    logEvent("code_unknown", { purchase_kind: p.kind, purchase_id: p.id, code: p.partner_code }, "error");
    return null;
  }

  // MESITA-6698: a purchase read without its split (the sweep's) reads it now.
  const excluded = p.excluded_amount ?? (await excludedOf(admin, { purchase_kind: p.kind, purchase_id: p.id }));
  const charge = await chargeFacts(stripe, { ...p, excluded_amount: excluded });
  const { error } = await admin.from("partner_commissions").upsert({
    partner_id: partnerId,
    code: p.partner_code,
    purchase_kind: p.kind,
    purchase_id: p.id,
    amount_paid_cents: charge.amountCents,
    commission_cents: commissionCents(charge.amountCents),
    currency: charge.currency,
    livemode: p.livemode,
    stripe_charge_id: charge.chargeId,
    status: "pending",
  }, { onConflict: "purchase_kind,purchase_id", ignoreDuplicates: true });
  if (error) throw new Error(`partner_commissions insert: ${error.message}`);
  const row = await readCommission(admin, p.kind, p.id);
  if (!row) throw new Error("partner_commissions: the row just written could not be read");
  logEvent("recorded", {
    commission_id: row.id,
    purchase_kind: p.kind,
    purchase_id: p.id,
    amount_paid_cents: row.amount_paid_cents,
    commission_cents: row.commission_cents,
    currency: row.currency,
  });
  return row;
}

// ── Send ───────────────────────────────────────────────────────────────────

/** pending → `to`, only from pending; the row after, or null when it had moved. */
async function movePending(admin: SupabaseClient, id: string, patch: Record<string, unknown>): Promise<CommissionRow | null> {
  const { data, error } = await admin
    .from("partner_commissions")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "pending")
    .select(COMMISSION_COLUMNS);
  if (error) throw new Error(`partner_commissions update: ${error.message}`);
  return ((data ?? []) as CommissionRow[])[0] ?? null;
}

/** The take-back split of a commission restated to `commissionCents`
 *  (MESITA-5950): taken_back_cents never above the new commission, and
 *  reversed, owed back and recovered never above what is left under it, so
 *  the write keeps partner_commissions_clawback_chk. Pure. */
export function clampTakeBack(
  row: Pick<CommissionRow, "taken_back_cents" | "reversed_cents" | "owed_back_cents" | "recovered_cents">,
  commissionCents: number,
): Pick<CommissionRow, "taken_back_cents" | "reversed_cents" | "owed_back_cents" | "recovered_cents"> {
  const taken = Math.max(0, Math.min(row.taken_back_cents ?? 0, commissionCents));
  const reversed = Math.max(0, Math.min(row.reversed_cents ?? 0, taken));
  const owed = Math.max(0, Math.min(row.owed_back_cents ?? 0, taken - reversed));
  const recovered = Math.max(0, Math.min(row.recovered_cents ?? 0, owed));
  return { taken_back_cents: taken, reversed_cents: reversed, owed_back_cents: owed, recovered_cents: recovered };
}

/** A pending commission restated to a new amount, its take-back clamped
 *  under the new commission in the same write (MESITA-5950). The write holds
 *  only while the take-back split is still the one the clamp was computed
 *  from; a take-back raised meanwhile (recordTakeBack needs no lease) is read
 *  again and clamped again. The row after, or null when it is no longer
 *  pending. */
async function restatePending(
  admin: SupabaseClient,
  row: CommissionRow,
  patch: { amount_paid_cents: number; commission_cents: number; currency: string },
): Promise<CommissionRow | null> {
  let current: CommissionRow | null = row;
  for (let pass = 0; pass < 3 && current && current.status === "pending"; pass++) {
    const clamp = clampTakeBack(current, patch.commission_cents);
    const { data, error } = await admin
      .from("partner_commissions")
      .update({ ...patch, ...clamp, updated_at: new Date().toISOString() })
      .eq("id", row.id)
      .eq("status", "pending")
      .eq("taken_back_cents", current.taken_back_cents ?? 0)
      .eq("reversed_cents", current.reversed_cents ?? 0)
      .eq("owed_back_cents", current.owed_back_cents ?? 0)
      .eq("recovered_cents", current.recovered_cents ?? 0)
      .select(COMMISSION_COLUMNS);
    if (error) throw new Error(`partner_commissions update: ${error.message}`);
    const moved = ((data ?? []) as CommissionRow[])[0];
    if (moved) {
      if (clamp.taken_back_cents !== (current.taken_back_cents ?? 0)) {
        logEvent("take_back_clamped", { commission_id: row.id, from_cents: current.taken_back_cents, to_cents: clamp.taken_back_cents, commission_cents: patch.commission_cents });
      }
      return moved;
    }
    current = await readById(admin, row.id);
  }
  return null;
}

type PartnerAccount = {
  id: string;
  stripe_account_id: string | null;
  stripe_livemode: boolean;
  payouts_ready: boolean;
  deactivated_at: string | null;
};

/** Why a partner cannot receive this commission now, or null when it can. Pure. */
export function partnerNotReady(partner: PartnerAccount | null, livemode: boolean): string | null {
  if (!partner) return "no_partner";
  if (partner.deactivated_at) return "partner_deactivated";
  if (!partner.stripe_account_id || partner.stripe_livemode !== livemode) return "no_account";
  if (!partner.payouts_ready) return "payouts_not_ready";
  return null;
}

/** The transfer Stripe already holds for this commission (a run whose row
 *  write failed), found by its transfer_group, or null. */
async function findTransfer(stripe: StripeCall, row: CommissionRow): Promise<Record<string, unknown> | null> {
  const list = await stripe("GET", "transfers", { transfer_group: transferKey(row.id), limit: 10 });
  const data = Array.isArray(list.data) ? (list.data as Array<Record<string, unknown>>) : [];
  return data.find((t) => (t.metadata as Record<string, unknown> | undefined)?.commission_id === row.id) ?? null;
}

// ── The lease (MESITA-5786) ────────────────────────────────────────────────

/** How long a runner may hold a row while it moves money for it. Longer than
 *  a Stripe call's worst case; a runner that died frees the row after it. */
export const LEASE_MS = 120_000;

/** Takes the row's lease (working_until free: null or past). The token to
 *  hand back, or null when another runner holds it. */
async function takeLease(admin: SupabaseClient, id: string): Promise<string | null> {
  const now = new Date();
  const until = new Date(now.getTime() + LEASE_MS).toISOString();
  const { data, error } = await admin
    .from("partner_commissions")
    .update({ working_until: until })
    .eq("id", id)
    .or(`working_until.is.null,working_until.lt.${now.toISOString()}`)
    .select("id");
  if (error) throw new Error(`partner_commissions lease: ${error.message}`);
  return ((data ?? []) as unknown[]).length > 0 ? until : null;
}

/** Hands the lease back, only if it is still this runner's. Never throws. */
async function freeLease(admin: SupabaseClient, id: string, token: string): Promise<void> {
  const { error } = await admin.from("partner_commissions").update({ working_until: null }).eq("id", id).eq("working_until", token);
  if (error) logEvent("lease_free_failed", { commission_id: id, error: error.message }, "error");
}

async function readById(admin: SupabaseClient, id: string): Promise<CommissionRow | null> {
  const { data, error } = await admin.from("partner_commissions").select(COMMISSION_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`partner_commissions read: ${error.message}`);
  return (data as CommissionRow | null) ?? null;
}

/** Gives a pending commission's netting back to the debts it recovered
 *  (partner_commission_unnet), before it is voided or restated. */
async function unnet(admin: SupabaseClient, row: CommissionRow): Promise<void> {
  if (row.netted_cents === null || row.netted_cents === undefined) return;
  const { error } = await admin.rpc("partner_commission_unnet", { p_commission: row.id });
  if (error) throw new Error(`partner_commission_unnet: ${error.message}`);
  if (row.netted_cents > 0) logEvent("unnetted", { commission_id: row.id, netted_cents: row.netted_cents });
}

/** What the commission's transfer moves: the commission less the debt taken
 *  out of it, never negative. Pure. */
export function transferCents(row: Pick<CommissionRow, "commission_cents" | "netted_cents">): number {
  return Math.max(0, row.commission_cents - (row.netted_cents ?? 0));
}

/** One step of a commission row, given where its purchase stands: void when
 *  nothing is due, the transfer when it is due and the partner can receive
 *  it, else unchanged. Answers the row after. Throws only on a failed
 *  database write or read; a Stripe refusal is logged and leaves it pending.
 *  The money moves under the row's lease: a row another runner holds is
 *  left as it is (that runner, or the cron, finishes it). */
export async function sendCommission(
  admin: SupabaseClient,
  stripe: StripeCall,
  row: CommissionRow,
  stage: PurchaseStage,
): Promise<CommissionRow> {
  if (row.status !== "pending" || stage === "wait") return row;
  const lease = await takeLease(admin, row.id);
  if (!lease) {
    logEvent("busy", { commission_id: row.id, step: "send" });
    return row;
  }
  try {
    const fresh = await readById(admin, row.id);
    if (!fresh || fresh.status !== "pending") return fresh ?? row;
    return await sendLeased(admin, stripe, fresh, stage);
  } finally {
    await freeLease(admin, row.id, lease);
  }
}

async function sendLeased(
  admin: SupabaseClient,
  stripe: StripeCall,
  row: CommissionRow,
  stage: PurchaseStage,
): Promise<CommissionRow> {
  // MESITA-5935: a take-back recorded on a pending row (a refund or a
  // dispute that found the row busy) means its payment went back: void.
  if (stage === "void" || row.commission_cents <= 0 || (row.taken_back_cents ?? 0) > 0) {
    await unnet(admin, row);
    const voided = await movePending(admin, row.id, { status: "void" });
    if (voided) logEvent("void", { commission_id: row.id, purchase_kind: row.purchase_kind, purchase_id: row.purchase_id });
    return voided ?? (await readCommission(admin, row.purchase_kind, row.purchase_id)) ?? row;
  }

  const { data: p, error: pErr } = await admin
    .from("partners")
    .select("id, stripe_account_id, stripe_livemode, payouts_ready, deactivated_at")
    .eq("id", row.partner_id)
    .maybeSingle();
  if (pErr) throw new Error(`partners read: ${pErr.message}`);
  const partner = (p as PartnerAccount | null) ?? null;
  const why = partnerNotReady(partner, row.livemode);
  if (why || !partner?.stripe_account_id) {
    logEvent("waiting", { commission_id: row.id, partner_id: row.partner_id, why });
    return row;
  }
  if (!row.stripe_charge_id) {
    logEvent("transfer_failed", { commission_id: row.id, error: "no_charge" }, "error");
    return row;
  }

  let transfer: Record<string, unknown>;
  try {
    const found = await findTransfer(stripe, row);
    if (found) {
      transfer = found;
    } else {
      // The charge as it stands now: a part refunded since the row was
      // written (a place's plan that could not start) is not commissioned.
      const now = factsOfCharge(await stripe("GET", `charges/${encodeURIComponent(row.stripe_charge_id)}`, EXPAND_BALANCE), await excludedOf(admin, row));
      const owed = commissionCents(now.amountCents);
      if (now.amountCents !== row.amount_paid_cents || now.currency !== row.currency || owed !== row.commission_cents) {
        // A netting made for the old amount goes back to its debts first.
        await unnet(admin, row);
        if (owed <= 0) {
          const voided = await movePending(admin, row.id, { status: "void" });
          if (voided) logEvent("void", { commission_id: row.id, purchase_kind: row.purchase_kind, purchase_id: row.purchase_id, via: "refunded" });
          return voided ?? (await readCommission(admin, row.purchase_kind, row.purchase_id)) ?? row;
        }
        const moved = await restatePending(admin, row, { amount_paid_cents: now.amountCents, commission_cents: owed, currency: now.currency });
        if (!moved) return (await readCommission(admin, row.purchase_kind, row.purchase_id)) ?? row;
        logEvent("restated", { commission_id: row.id, from_cents: row.commission_cents, to_cents: owed, currency: now.currency, taken_back_cents: moved.taken_back_cents });
        row = moved;
        // A take-back that landed while the charge was read (a refund or a
        // dispute that found the row busy) means its payment went back: the
        // restated row is void, never transferred.
        if ((row.taken_back_cents ?? 0) > 0) {
          const voided = await movePending(admin, row.id, { status: "void" });
          if (voided) logEvent("void", { commission_id: row.id, purchase_kind: row.purchase_kind, purchase_id: row.purchase_id, via: "taken_back" });
          return voided ?? (await readCommission(admin, row.purchase_kind, row.purchase_id)) ?? row;
        }
      }
      // MESITA-5786: what the partner owes comes off this commission first
      // (partner_commission_net, once per row: a retry keeps the first
      // netting, so the transfer it makes is the one a lost answer made).
      if (row.netted_cents === null || row.netted_cents === undefined) {
        const { data: netted, error: netErr } = await admin.rpc("partner_commission_net", { p_commission: row.id });
        if (netErr) throw new Error(`partner_commission_net: ${netErr.message}`);
        row = { ...row, netted_cents: Math.max(0, Math.min(row.commission_cents, Number(netted ?? 0) || 0)) };
        if ((row.netted_cents ?? 0) > 0) {
          logEvent("netted", { commission_id: row.id, partner_id: row.partner_id, netted_cents: row.netted_cents, currency: row.currency });
        }
      }
      if (transferCents(row) <= 0) {
        // A debt consumed the whole commission: nothing is transferred, and
        // the row reads transferred for zero (netted_cents says why).
        const done = await movePending(admin, row.id, { status: "transferred", transferred_at: new Date().toISOString() });
        if (done) {
          logEvent("transferred", { commission_id: row.id, transfer_id: null, commission_cents: row.commission_cents, netted_cents: row.netted_cents, transfer_cents: 0, note: "consumed_by_debt" });
        }
        return done ?? (await readCommission(admin, row.purchase_kind, row.purchase_id)) ?? row;
      }
      transfer = await postTransfer(stripe, row, partner.stripe_account_id);
    }
  } catch (err) {
    const fields = {
      commission_id: row.id,
      partner_id: row.partner_id,
      code: err instanceof StripeError ? err.code : null,
      error: errorMessage(err),
    };
    logEvent("transfer_failed", fields, "error");
    return row;
  }
  const transferId = typeof transfer.id === "string" ? transfer.id : null;
  if (!transferId) {
    logEvent("transfer_failed", { commission_id: row.id, error: "no_transfer_id" }, "error");
    return row;
  }
  const done = await movePending(admin, row.id, {
    status: "transferred",
    stripe_transfer_id: transferId,
    transferred_at: new Date().toISOString(),
  });
  if (done) {
    logEvent("transferred", {
      commission_id: row.id,
      transfer_id: transferId,
      commission_cents: row.commission_cents,
      netted_cents: row.netted_cents ?? 0,
      transfer_cents: transferCents(row),
      currency: row.currency,
    });
  }
  return done ?? (await readCommission(admin, row.purchase_kind, row.purchase_id)) ?? row;
}

/** The one transfer of a commission row, from Mesita's balance to the
 *  partner's account, drawn on the row's charge: the commission less the
 *  debt netted out of it (transferCents). */
function postTransfer(stripe: StripeCall, row: CommissionRow, destination: string): Promise<Record<string, unknown>> {
  return stripe("POST", "transfers", {
    amount: toStripeAmount(transferCents(row), row.currency),
    currency: row.currency,
    destination,
    source_transaction: row.stripe_charge_id,
    transfer_group: transferKey(row.id),
    description: `Mesita partner commission · ${row.code}`,
    metadata: {
      mesita_kind: "partner_commission",
      commission_id: row.id,
      partner_id: row.partner_id,
      code: row.code,
      purchase_kind: row.purchase_kind,
      purchase_id: row.purchase_id,
      commission_cents: String(row.commission_cents),
      netted_cents: String(row.netted_cents ?? 0),
    },
  }, { idempotencyKey: transferIdempotencyKey(row.id, destination, transferCents(row)) });
}

// ── One purchase, from a settle path ───────────────────────────────────────

/** What each settle path calls once a purchase moved: with a code and the
 *  flag on, records the commission (unless the purchase is already void),
 *  then makes the transfer, waits, or voids it. Never throws: a failure is
 *  logged, and the cron records or retries it. Answers the row after, or
 *  null when there is none. */
export async function commissionStep(
  admin: SupabaseClient,
  stripe: StripeCall,
  p: CommissionPurchase,
): Promise<CommissionRow | null> {
  if (!p.partner_code) return null;
  try {
    const stage = purchaseStage(p.kind, p.status, p.plan_status);
    if (stage === "void") {
      // The payment went back (or never stood): a pending commission is
      // void, one already transferred is taken back in full (MESITA-5786).
      // Not behind the flag: a transfer made is money either way.
      const row = await readCommission(admin, p.kind, p.id);
      if (!row) return null;
      if (row.status === "pending") return await sendCommission(admin, stripe, row, stage);
      return await reverseCommission(admin, stripe, row, { wantCents: row.commission_cents, why: "refund" });
    }
    if (!(await flagOn(admin, "genesis_partners"))) return null;
    const row = await recordCommission(admin, stripe, p);
    if (!row) return null;
    return await sendCommission(admin, stripe, row, stage);
  } catch (err) {
    logEvent("step_failed", { purchase_kind: p.kind, purchase_id: p.id, error: errorMessage(err) }, "error");
    return null;
  }
}

// ── Taking it back (MESITA-5786) ───────────────────────────────────────────
//
// Pato, 2026-12-04 (Genesis I3, point 20): "If a payment is disputed or
// reversed, reverse the transfer if the partner's balance allows it, and
// otherwise deduct it from their next commissions."
//
//   reverseCommission  a commission still pending becomes void (never sent);
//                      a part refund of a pending one changes nothing here
//                      (sendCommission restates it from the charge before
//                      its transfer). One transferred: taken_back_cents
//                      rises to what is due back, a Stripe transfer reversal
//                      takes it from the partner's account (key
//                      partner-commission-reverse-<row id>-<cents taken
//                      back>), and what Stripe refuses for the partner's
//                      balance, or what was never transferred (a debt
//                      consumed it), becomes owed_back_cents, which
//                      partner_commission_net takes out of the partner's
//                      next commissions. Under the row's lease; Stripe's own
//                      amount_reversed is read before any reversal, so a
//                      reversal made whose write was lost is never made
//                      twice.
//   takeBackCommission what the platform webhook calls on charge.refunded
//                      and charge.dispute.created: how much is due back, from
//                      the charge as Stripe reads it now (a part refund: 50%
//                      of what was refunded since the commission was
//                      counted, half up), or all of it for a dispute.

export type TakeBackWhy = "refund" | "dispute";

/** What a refund takes back of a commission: 50% of the refunded part of
 *  what the commission was counted on, half up, never more than the
 *  commission. `keptCents`: what the charge keeps now, in the row's
 *  settlement currency. Pure. 89910 paid, 44955 kept → 22478. */
export function refundTakeBackCents(row: Pick<CommissionRow, "amount_paid_cents" | "commission_cents">, keptCents: number): number {
  const refunded = row.amount_paid_cents - Math.max(0, keptCents);
  if (refunded <= 0) return 0;
  if (refunded >= row.amount_paid_cents) return row.commission_cents;
  return Math.min(row.commission_cents, commissionCents(refunded));
}

/** The status a commission's numbers give (partner_commission_status_after
 *  in SQL, the same rule). Pure. */
export function statusAfter(
  row: Pick<CommissionRow, "status" | "commission_cents" | "taken_back_cents" | "reversed_cents" | "owed_back_cents" | "recovered_cents">,
): PartnerCommissionStatus {
  if (row.status !== "transferred" && row.status !== "owed_back" && row.status !== "reversed") return row.status;
  // Not settled yet (a Stripe failure the cron retries): it keeps its status.
  if (row.reversed_cents + row.owed_back_cents < row.taken_back_cents) return row.status;
  if (row.taken_back_cents < row.commission_cents || row.commission_cents === 0) return "transferred";
  return row.owed_back_cents > row.recovered_cents ? "owed_back" : "reversed";
}

/** The Stripe idempotency key of the reversal that brings a commission's
 *  taken-back total to `takenBackCents`: the same event twice asks once. */
export const reverseKey = (commissionId: string, takenBackCents: number) => `partner-commission-reverse-${commissionId}-${takenBackCents}`;

/** The Stripe error codes that say the partner's balance does not cover a
 *  transfer reversal (MESITA-5950): `balance_insufficient`, Stripe's error
 *  code for a transfer or payout the account's available balance cannot
 *  cover, and `insufficient_funds`, the same refusal in its other shape. */
export const BALANCE_REFUSAL_CODES: ReadonlySet<string> = new Set(["balance_insufficient", "insufficient_funds"]);

/** Stripe's refusal of a transfer reversal for the partner's balance, and
 *  nothing else (MESITA-5950). What is refused is owed back and comes off
 *  the partner's next commissions, Pato's rule (Genesis I3, point 20). Any
 *  other answer (a 400 for a request of ours Stripe will not take, a 5xx, a
 *  429, a network failure) is not the partner's debt: it is logged at error
 *  level (reversal_rejected / reversal_failed), the row keeps its take-back
 *  unsettled, and the sweep retries it every run. */
export function isBalanceRefusal(err: unknown): boolean {
  return err instanceof StripeError && BALANCE_REFUSAL_CODES.has(err.code);
}

/** A commission whose payment went back, in whole or part. Answers the row
 *  after. Throws when the row is held by another runner (`busy`), on a
 *  failed database write, or on a Stripe failure that is not the balance
 *  refusal (nothing is marked owed: the caller's retry, or the cron, finishes
 *  it). */
export async function reverseCommission(
  admin: SupabaseClient,
  stripe: StripeCall,
  row: CommissionRow,
  opts: { wantCents: number; why: TakeBackWhy },
): Promise<CommissionRow> {
  if (row.status === "void") return row;
  // MESITA-5935: what is due back is written before the lease is asked for,
  // so a runner that finds the row held still leaves the take-back on it:
  // the holder (a pending row reads void), or the sweep, settles it.
  await recordTakeBack(admin, row, opts.wantCents);
  const lease = await takeLease(admin, row.id);
  if (!lease) {
    logEvent("busy", { commission_id: row.id, step: "reverse" });
    throw new Error(`commission_busy: ${row.id}`);
  }
  try {
    let fresh = await readById(admin, row.id);
    if (!fresh || fresh.status === "void") return fresh ?? row;
    const want = Math.max(0, Math.min(fresh.commission_cents, opts.wantCents));

    if (fresh.status === "pending") {
      if (want < fresh.commission_cents) return fresh; // restated before its transfer
      await unnet(admin, fresh);
      const voided = await movePending(admin, fresh.id, { status: "void" });
      if (voided) logEvent("void", { commission_id: fresh.id, purchase_kind: fresh.purchase_kind, purchase_id: fresh.purchase_id, via: opts.why });
      return voided ?? (await readById(admin, fresh.id)) ?? fresh;
    }

    if (want > fresh.taken_back_cents) {
      const { data, error } = await admin
        .from("partner_commissions")
        .update({ taken_back_cents: want, updated_at: new Date().toISOString() })
        .eq("id", fresh.id)
        .eq("taken_back_cents", fresh.taken_back_cents)
        .eq("working_until", lease)
        .select(COMMISSION_COLUMNS);
      if (error) throw new Error(`partner_commissions update: ${error.message}`);
      const moved = ((data ?? []) as CommissionRow[])[0];
      if (!moved) throw new Error(`commission_moved: ${fresh.id}`);
      logEvent("taking_back", { commission_id: fresh.id, why: opts.why, from_cents: fresh.taken_back_cents, to_cents: want, currency: fresh.currency });
      fresh = moved;
    }
    return await settleTakeBack(admin, stripe, fresh, lease, opts.why);
  } finally {
    await freeLease(admin, row.id, lease);
  }
}

/** Raises taken_back_cents to what is due back, without the lease: only up,
 *  never past commission_cents, never on a void row. A pending row takes
 *  only a whole take-back (a part refund of a pending commission is a
 *  restatement before its transfer, sendCommission's). The write holds only
 *  while the row still has the numbers read, so a concurrent restatement or
 *  raise wins and this one changes nothing. */
async function recordTakeBack(admin: SupabaseClient, row: CommissionRow, wantCents: number): Promise<void> {
  const commission = row.commission_cents;
  const want = Math.max(0, Math.min(commission, wantCents));
  let current: CommissionRow | null = row;
  // A pending row moved to transferred meanwhile (its holder made the
  // transfer) is read again and raised as a transferred one.
  for (let pass = 0; pass < 3 && current; pass++) {
    if (current.status === "void" || current.commission_cents !== commission) return;
    if (want <= (current.taken_back_cents ?? 0)) return;
    if (current.status === "pending" && want < commission) return;
    const statuses = current.status === "pending" ? ["pending"] : ["transferred", "owed_back", "reversed"];
    const { data, error } = await admin
      .from("partner_commissions")
      .update({ taken_back_cents: want, updated_at: new Date().toISOString() })
      .eq("id", row.id)
      .in("status", statuses)
      .eq("commission_cents", commission)
      .eq("taken_back_cents", current.taken_back_cents ?? 0)
      .select("id");
    if (error) throw new Error(`partner_commissions update: ${error.message}`);
    if (((data ?? []) as unknown[]).length > 0) {
      logEvent("taking_back", { commission_id: row.id, from_cents: current.taken_back_cents ?? 0, to_cents: want, currency: row.currency, recorded: "before_lease" });
      return;
    }
    current = await readById(admin, row.id);
  }
}

/** Brings reversed_cents + owed_back_cents up to taken_back_cents: first a
 *  Stripe reversal of what the transfer still holds, then the rest owed.
 *  Under the caller's lease. */
async function settleTakeBack(
  admin: SupabaseClient,
  stripe: StripeCall,
  row: CommissionRow,
  lease: string,
  why: TakeBackWhy | "sweep",
): Promise<CommissionRow> {
  let reversed = row.reversed_cents;
  let owed = row.owed_back_cents;
  const sent = transferCents(row);
  let stripeError: unknown = null;

  if (row.taken_back_cents - reversed - owed > 0 && row.stripe_transfer_id && sent - reversed > 0) {
    try {
      // Stripe's own count first: a reversal made whose write was lost.
      const tr = await stripe("GET", `transfers/${encodeURIComponent(row.stripe_transfer_id)}`);
      const onStripe = fromStripeAmount(Number(tr.amount_reversed ?? 0) || 0, row.currency);
      if (onStripe > reversed) reversed = Math.min(sent, onStripe);
      const take = Math.min(row.taken_back_cents - reversed - owed, sent - reversed);
      if (take > 0) {
        try {
          await stripe("POST", `transfers/${encodeURIComponent(row.stripe_transfer_id)}/reversals`, {
            amount: toStripeAmount(take, row.currency),
            description: `Mesita partner commission taken back · ${why}`,
            metadata: {
              mesita_kind: "partner_commission_reversal",
              commission_id: row.id,
              partner_id: row.partner_id,
              taken_back_cents: String(row.taken_back_cents),
              why,
            },
          }, { idempotencyKey: reverseKey(row.id, row.taken_back_cents) });
          reversed += take;
          logEvent("reversed", { commission_id: row.id, transfer_id: row.stripe_transfer_id, reversed_cents: take, currency: row.currency, why });
        } catch (err) {
          if (!isBalanceRefusal(err)) {
            // Not the partner's balance: never their debt. Left unsettled
            // for the sweep's retry (MESITA-5950).
            if (err instanceof StripeError && err.httpStatus >= 400 && err.httpStatus < 500) {
              logEvent("reversal_rejected", {
                commission_id: row.id,
                partner_id: row.partner_id,
                cents: take,
                currency: row.currency,
                http_status: err.httpStatus,
                type: err.type,
                code: err.code,
                error: errorMessage(err),
              }, "error");
            }
            throw err;
          }
          logEvent("reversal_refused", {
            commission_id: row.id,
            partner_id: row.partner_id,
            cents: take,
            currency: row.currency,
            code: err instanceof StripeError ? err.code : null,
          }, "error");
        }
      }
    } catch (err) {
      stripeError = err;
    }
  }
  // Whatever is still due and was not reversed is owed, unless Stripe
  // failed some other way: then nothing more is marked, and a retry asks
  // Stripe again.
  if (!stripeError) {
    const rest = row.taken_back_cents - reversed - owed;
    if (rest > 0) {
      owed += rest;
      logEvent("owed_back", { commission_id: row.id, partner_id: row.partner_id, owed_cents: rest, currency: row.currency, why });
    }
  }

  // The write: recovered_cents may move under partner_commission_net
  // meanwhile (another commission of the partner), so the status is computed
  // from the value read and the write holds only while it is still that.
  let after: CommissionRow | null = null;
  let current = row;
  for (let pass = 0; pass < 3 && !after; pass++) {
    const status = statusAfter({ ...current, reversed_cents: reversed, owed_back_cents: owed } as CommissionRow);
    const patch: Record<string, unknown> = {
      reversed_cents: reversed,
      owed_back_cents: owed,
      status,
      updated_at: new Date().toISOString(),
    };
    // Written once: a redelivery or a retry on a row already settled keeps
    // the first time (MESITA-5935).
    if ((status === "reversed" || status === "owed_back") && !current.reversed_at) patch.reversed_at = new Date().toISOString();
    const { data, error } = await admin
      .from("partner_commissions")
      .update(patch)
      .eq("id", row.id)
      .eq("working_until", lease)
      .eq("recovered_cents", current.recovered_cents)
      .select(COMMISSION_COLUMNS);
    if (error) throw new Error(`partner_commissions update: ${error.message}`);
    after = ((data ?? []) as CommissionRow[])[0] ?? null;
    if (!after) current = (await readById(admin, row.id)) ?? current;
  }
  if (!after) throw new Error(`commission_moved: ${row.id}`);
  if (stripeError) {
    logEvent("reversal_failed", { commission_id: row.id, error: errorMessage(stripeError) }, "error");
    throw stripeError;
  }
  return after;
}

/** The sweep's finish of a take-back left unsettled. Throws when busy or
 *  when Stripe fails again (counted; the next tick tries again). */
async function finishTakeBack(admin: SupabaseClient, stripe: StripeCall, row: CommissionRow): Promise<CommissionRow> {
  const lease = await takeLease(admin, row.id);
  if (!lease) throw new Error(`commission_busy: ${row.id}`);
  try {
    const fresh = await readById(admin, row.id);
    if (!fresh || fresh.taken_back_cents - fresh.reversed_cents - fresh.owed_back_cents <= 0) return fresh ?? row;
    return await settleTakeBack(admin, stripe, fresh, lease, "sweep");
  } finally {
    await freeLease(admin, row.id, lease);
  }
}

/** A purchase's commission row, or null (no code, or none recorded). */
export function readCommissionOf(admin: SupabaseClient, kind: PartnerPurchaseKind, purchaseId: string): Promise<CommissionRow | null> {
  return readCommission(admin, kind, purchaseId);
}

/** The platform webhook's step on charge.refunded and charge.dispute.created
 *  for a purchase. `none` when the purchase has no commission; else the
 *  row's status after. Throws when the work could not finish (the event
 *  answers 5xx and Stripe delivers it again). */
export async function takeBackCommission(
  admin: SupabaseClient,
  stripe: StripeCall,
  kind: PartnerPurchaseKind,
  purchaseId: string,
  why: TakeBackWhy,
): Promise<{ outcome: "none" } | { outcome: PartnerCommissionStatus; commission_id: string; taken_back_cents: number }> {
  const row = await readCommission(admin, kind, purchaseId);
  if (!row) return { outcome: "none" };
  let want = row.commission_cents;
  if (why === "refund") {
    if (!row.stripe_charge_id) throw new Error(`commission ${row.id}: no charge`);
    const now = factsOfCharge(await stripe("GET", `charges/${encodeURIComponent(row.stripe_charge_id)}`, EXPAND_BALANCE), await excludedOf(admin, row));
    if (now.currency !== row.currency) throw new Error(`commission ${row.id}: charge settles in ${now.currency}, row in ${row.currency}`);
    want = refundTakeBackCents(row, now.amountCents);
  }
  if (want <= 0 && row.status !== "pending") return { outcome: row.status, commission_id: row.id, taken_back_cents: row.taken_back_cents };
  const after = await reverseCommission(admin, stripe, row, { wantCents: want, why });
  return { outcome: after.status, commission_id: after.id, taken_back_cents: after.taken_back_cents };
}

// ── The sweep (cron-partner-transfers-sync) ────────────────────────────────

/** How far back the sweep looks for a purchase whose commission a settle
 *  path missed. */
export const BACKFILL_DAYS = 30;

export type SyncCounts = { recorded: number; transferred: number; voided: number; waiting: number; failed: number };

/** MESITA-6698: the part of a commission row's charge that never earns (an
 *  add's place line), read from its purchase; 0 for Premier. Throws on a
 *  failed read. */
async function excludedOf(admin: SupabaseClient, row: Pick<CommissionRow, "purchase_kind" | "purchase_id">): Promise<number> {
  if (row.purchase_kind !== "place_create") return 0;
  const p = await readPurchase(admin, "place_create", row.purchase_id);
  return p?.excluded_amount ?? 0;
}

/** The purchase a commission row is for, read now; null when it is gone. */
async function readPurchase(admin: SupabaseClient, kind: PartnerPurchaseKind, id: string): Promise<CommissionPurchase | null> {
  if (kind === "premier") {
    const { data, error } = await admin.from(REFILL_TABLE).select(REFILL_COLUMNS).eq("id", id).maybeSingle();
    if (error) throw new Error(`${REFILL_TABLE} read: ${error.message}`);
    return data ? fromRefillPurchase(data as Parameters<typeof fromRefillPurchase>[0]) : null;
  }
  const { data, error } = await admin.from(PLACE_TABLE).select(PLACE_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`${PLACE_TABLE} read: ${error.message}`);
  return data ? fromPlaceCreate(data as Parameters<typeof fromPlaceCreate>[0]) : null;
}

/** Purchases of the last BACKFILL_DAYS with a code (newest first, so a
 *  purchase a settle path just missed is read first), in a state that owes a
 *  commission row, that have none. The filter runs in SQL before the limit
 *  (partner_commissions_missing, MESITA-5935), so purchases that already
 *  have their row never crowd out one that does not. */
export type MissingPurchase = {
  kind: PartnerPurchaseKind;
  id: string;
  partner_code: string | null;
  livemode: boolean;
  payment_intent_id: string | null;
  charge_id: string | null;
  status: string;
  plan_status: string | null;
};

async function missingCommissions(admin: SupabaseClient, livemode: boolean, limit: number, nowMs: number): Promise<CommissionPurchase[]> {
  const since = new Date(nowMs - BACKFILL_DAYS * 86_400_000).toISOString();
  const { data, error } = await admin.rpc("partner_commissions_missing", { p_livemode: livemode, p_since: since, p_limit: limit });
  if (error) throw new Error(`partner_commissions_missing: ${error.message}`);
  return ((data ?? []) as MissingPurchase[]).map((m) => ({
    kind: m.kind,
    id: m.id,
    partner_code: m.partner_code,
    livemode: m.livemode,
    payment_intent_id: m.payment_intent_id,
    charge_id: m.charge_id,
    status: m.status,
    plan_status: m.plan_status,
  }));
}

/** cron-partner-transfers-sync's work in this Stripe mode: (1) records the
 *  commission of every recent coded purchase a settle path missed, (2)
 *  steps every pending row (transfer, void or wait) against its purchase as
 *  it stands now, (3) finishes a take-back left unsettled (MESITA-5786).
 *  With genesis_partners off, (1) and (2) are skipped (nothing is recorded
 *  and no transfer is made; the answer says flag_off) but (3) still runs: a
 *  transfer made is money either way (MESITA-5935). Each failure is logged
 *  and counted; one row never stops the others. (3) runs first, and the run
 *  starts no new row once its time budget is spent (MESITA-5950: answer
 *  `stopped: "time_budget"`); what is left is read again by the next run. */
export async function syncPartnerCommissions(
  admin: SupabaseClient,
  stripe: StripeCall,
  opts: SweepOpts,
): Promise<SweepCounts> {
  const counts: SweepCounts = {
    recorded: 0,
    transferred: 0,
    voided: 0,
    waiting: 0,
    failed: 0,
    taken_back: 0,
  };
  const clock = opts.clock ?? Date.now;
  const deadline = clock() + (opts.budgetMs ?? SWEEP_BUDGET_MS);
  const out = (): boolean => {
    if (clock() < deadline) return false;
    counts.stopped = "time_budget";
    return true;
  };
  // Money that already left first (MESITA-5950): a take-back is never
  // starved by a long backlog of rows still to transfer.
  await sweepTakeBacks(admin, stripe, opts, counts, out);
  if (await flagOn(admin, "genesis_partners")) {
    if (!out()) await sweepOwed(admin, stripe, opts, counts, out);
  } else counts.skipped = "flag_off";
  if (counts.stopped) logEvent("sweep_stopped", { why: counts.stopped, budget_ms: opts.budgetMs ?? SWEEP_BUDGET_MS, ...counts });
  return counts;
}

/** How long one sweep run may start new rows (MESITA-5950). pg_cron's
 *  request gives up at 50 s and the Edge Function's own wall clock is far
 *  above; a run stops starting rows at 40 s, so the one in flight finishes
 *  inside both and the next tick (5 minutes) continues where it stopped:
 *  every row left is still pending or still open, read again then. */
export const SWEEP_BUDGET_MS = 40_000;

export type SweepOpts = {
  livemode: boolean;
  limit: number;
  /** The backfill window's now (a fixed time in tests). */
  nowMs?: number;
  /** The wall clock the budget is read on (Date.now; a fake in tests). */
  clock?: () => number;
  /** SWEEP_BUDGET_MS unless given. */
  budgetMs?: number;
};

export type SweepCounts = SyncCounts & {
  skipped?: "flag_off";
  taken_back: number;
  /** Set when the run stopped at its time budget with rows left. */
  stopped?: "time_budget";
};

/** Steps (1) and (2) of the sweep, behind the flag. `out()` is read before
 *  each row: true once the run's time budget is spent, and the rest waits
 *  for the next run. */
async function sweepOwed(
  admin: SupabaseClient,
  stripe: StripeCall,
  opts: SweepOpts,
  counts: SyncCounts,
  out: () => boolean,
): Promise<void> {
  const tally = (before: string | null, after: CommissionRow | null) => {
    if (!after) return;
    if (before === null) counts.recorded++;
    if (after.status === "transferred" && before !== "transferred") counts.transferred++;
    else if (after.status === "void" && before !== "void") counts.voided++;
    else if (after.status === "pending") counts.waiting++;
  };

  // 1. Purchases whose commission a settle path missed.
  let missing: CommissionPurchase[] = [];
  try {
    missing = await missingCommissions(admin, opts.livemode, opts.limit, opts.nowMs ?? Date.now());
  } catch (err) {
    counts.failed++;
    logEvent("sweep_read_failed", { step: "missing", error: errorMessage(err) }, "error");
  }
  const stepped = new Set<string>();
  for (const p of missing) {
    if (out()) return;
    try {
      const stage = purchaseStage(p.kind, p.status, p.plan_status);
      const row = await recordCommission(admin, stripe, p);
      if (!row) continue;
      stepped.add(row.id);
      tally(null, await sendCommission(admin, stripe, row, stage));
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { purchase_kind: p.kind, purchase_id: p.id, error: errorMessage(err) }, "error");
    }
  }

  // 2. Every pending row, against its purchase now, oldest first. Rows that
  // wait (a partner not ready) stay pending, so the read pages on past them
  // (MESITA-5935): a newer row is never left behind a page of waiting ones.
  // Two passes: first only the rows of partners whose payouts are ready, then
  // every row (a refund still voids a waiting partner's row). Any guest can
  // make a code before Stripe (MESITA-6280), so waiting rows can outnumber
  // PENDING_PAGES pages; the first pass keeps them from starving a partner
  // who can be paid. The ready filter embeds through the code: the row's only
  // foreign key is (partner_id, code) → partner_codes, and partner_codes is
  // what points at partners. A direct `partners!inner` embed has no
  // relationship and PostgREST refuses the whole read (MESITA-6819).
  const seen = new Set<string>(stepped);
  for (const readyOnly of [true, false]) {
    let cursor: string | null = null;
    for (let page = 0; page < PENDING_PAGES; page++) {
      let q = admin
        .from("partner_commissions")
        .select(readyOnly ? `${COMMISSION_COLUMNS}, ${READY_EMBED}` : COMMISSION_COLUMNS)
        .eq("status", "pending")
        .eq("livemode", opts.livemode);
      if (readyOnly) q = q.eq(READY_FILTER, true);
      if (cursor) q = q.gte("created_at", cursor);
      const { data: pending, error } = await q.order("created_at", { ascending: true }).order("id", { ascending: true }).limit(opts.limit);
      if (error) {
        counts.failed++;
        logEvent("sweep_read_failed", { step: readyOnly ? "pending_ready" : "pending", error: error.message }, "error");
        return;
      }
      const rows = ((pending ?? []) as unknown as Array<CommissionRow & { partner_codes?: unknown }>).map(({ partner_codes: _, ...r }) => r as CommissionRow);
      const fresh = rows.filter((r) => !seen.has(r.id));
      for (const row of fresh) {
        if (out()) return;
        seen.add(row.id);
        try {
          const purchase = await readPurchase(admin, row.purchase_kind, row.purchase_id);
          const stage: PurchaseStage = purchase ? purchaseStage(purchase.kind, purchase.status, purchase.plan_status) : "void";
          tally(row.status, await sendCommission(admin, stripe, row, stage));
        } catch (err) {
          counts.failed++;
          logEvent("sweep_failed", { commission_id: row.id, error: errorMessage(err) }, "error");
        }
      }
      if (rows.length < opts.limit) break;
      const last = rows[rows.length - 1].created_at;
      // A page of rows this run already handled, all at the cursor: no way on.
      if (fresh.length === 0 && last === cursor) break;
      cursor = last;
    }
  }
}

/** The pending-ready read's embed and filter (MESITA-6819): commission →
 *  its code (partner_commissions_partner_code_fkey) → the code's partner
 *  (partner_codes_partner_id_fkey). Both inner, so a row whose partner is
 *  not ready is not returned. Exported for the test that pins them to the
 *  foreign keys. */
export const READY_EMBED = "partner_codes!inner(partners!inner(payouts_ready))";
export const READY_FILTER = "partner_codes.partners.payouts_ready";

/** How many pages of pending rows one sweep reads (each of the cron's
 *  limit): the cron runs every 5 minutes, so a longer backlog finishes on
 *  the next runs. */
const PENDING_PAGES = 10;

/** Step (3): MESITA-5786, a take-back that did not finish (taken_back_cents
 *  above what was reversed and owed: a Stripe failure, a runner that died,
 *  or a refund that found the row busy). Filtered in SQL before the limit
 *  (partner_commission_take_backs_open, MESITA-5935). Runs with the flag
 *  off too. */
async function sweepTakeBacks(
  admin: SupabaseClient,
  stripe: StripeCall,
  opts: { livemode: boolean; limit: number },
  counts: SyncCounts & { taken_back: number },
  out: () => boolean,
): Promise<void> {
  const { data: taking, error: takeErr } = await admin.rpc("partner_commission_take_backs_open", {
    p_livemode: opts.livemode,
    p_limit: opts.limit,
  });
  if (takeErr) {
    counts.failed++;
    logEvent("sweep_read_failed", { step: "taking_back", error: takeErr.message }, "error");
    return;
  }
  for (const row of (taking ?? []) as CommissionRow[]) {
    if (out()) return;
    try {
      const after = await finishTakeBack(admin, stripe, row);
      if (after.taken_back_cents - after.reversed_cents - after.owed_back_cents <= 0) counts.taken_back++;
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { commission_id: row.id, step: "taking_back", error: errorMessage(err) }, "error");
    }
  }
}
