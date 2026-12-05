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
//                      carries a code: amount_paid_cents = what Stripe
//                      charged (read from Stripe, never from a client),
//                      commission_cents = 30% of it rounded half up, the
//                      charge's currency, status pending. A second call
//                      finds the row and writes nothing.
//   sendCommission     pending → transferred: one transfer under the key
//                      partner-commission-<row id>. Before it asks Stripe
//                      for a transfer it looks for one already made for the
//                      row (its transfer_group), so a run past Stripe's 24 h
//                      key window still makes one transfer. pending → void
//                      when the purchase was refunded before any transfer.
//   commissionStep     what each settle path calls: record if missing, then
//                      send, wait or void by where the purchase stands.
//                      Never throws; a failure is logged and left pending.
//   syncPartnerCommissions
//                      cron-partner-transfers-sync (every 5 minutes): records
//                      what a settle path missed and retries every pending
//                      row.
//
// When the transfer is made (purchaseStage): a Premier purchase once its days
// are granted; a place-creation payment once the place is created. A
// place-creation payment that refunds because the create failed voids its
// commission before any transfer. A partner whose account is not ready (no
// account in this Stripe mode, payouts not ready, or left the program) keeps
// the row pending until it is. Refunds and disputes after a transfer are
// MESITA-5786's.
//
// Everything is behind genesis_partners: off, nothing is recorded and no
// transfer is made, even for a row that carries a code (the pending rows wait).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagOn } from "../core/flags.ts";
import { errorMessage } from "../core/errors.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { PARTNER_COMMISSION_PERCENT } from "./code.ts";
import type { PartnerCommissionStatus, PartnerPurchaseKind } from "./admin.ts";

// ── The numbers ────────────────────────────────────────────────────────────

/** PARTNER_COMMISSION_PERCENT of what was paid, in minor units, rounded half
 *  up. 89910 → 26973, 900 → 270, 900000 → 270000. Pure. */
export function commissionCents(paidCents: number): number {
  if (!Number.isSafeInteger(paidCents) || paidCents <= 0) return 0;
  return Math.floor((paidCents * PARTNER_COMMISSION_PERCENT + 50) / 100);
}

/** The Stripe idempotency key of a commission's transfer, and its
 *  transfer_group: one transfer per commission row. */
export const transferKey = (commissionId: string) => `partner-commission-${commissionId}`;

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
};

export const COMMISSION_COLUMNS =
  "id, partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency, livemode, stripe_charge_id, stripe_transfer_id, status, created_at";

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
}): CommissionPurchase {
  return {
    kind: "place_create",
    id: p.id,
    partner_code: p.partner_code ?? null,
    livemode: p.livemode,
    payment_intent_id: p.payment_intent_id,
    charge_id: p.stripe_charge_id,
    status: p.status,
  };
}

const REFILL_TABLE = "premier_refill_purchases";
const REFILL_COLUMNS = "id, partner_code, livemode, stripe_payment_intent_id, status";
const PLACE_TABLE = "place_creation_payments";
const PLACE_COLUMNS = "id, partner_code, livemode, payment_intent_id, stripe_charge_id, status";

/** Where a purchase stands for its commission. Pure.
 *    due   the purchase is final: the transfer is made
 *    wait  paid, the thing bought not given yet: record, do not transfer
 *    void  refunded, refused, disputed or never paid: nothing is due */
export type PurchaseStage = "due" | "wait" | "void";
export function purchaseStage(kind: PartnerPurchaseKind, status: string): PurchaseStage {
  if (kind === "premier") {
    if (status === "granted") return "due";
    if (status === "open" || status === "paid") return "wait";
    return "void"; // expired, refunded, refund_needed, disputed
  }
  if (status === "created") return "due";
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

export type ChargeFacts = { chargeId: string; amountCents: number; currency: string };

/** The charge that paid the purchase, as Stripe says it now: its id, what
 *  was received and the currency. Throws when Stripe does not say paid. */
export async function chargeFacts(stripe: StripeCall, p: CommissionPurchase): Promise<ChargeFacts> {
  if (p.payment_intent_id) {
    const pi = await stripe("GET", `payment_intents/${encodeURIComponent(p.payment_intent_id)}`);
    if (pi.status !== "succeeded") throw new Error(`payment_intent ${p.payment_intent_id} is ${String(pi.status)}`);
    const latest = pi.latest_charge;
    const chargeId = typeof latest === "string" ? latest : (latest as { id?: string } | null)?.id ?? p.charge_id;
    const amount = Number(pi.amount_received);
    if (!chargeId || !Number.isSafeInteger(amount) || amount <= 0) throw new Error(`payment_intent ${p.payment_intent_id}: no charge`);
    return { chargeId, amountCents: amount, currency: String(pi.currency ?? "").toLowerCase() };
  }
  if (p.charge_id) {
    const ch = await stripe("GET", `charges/${encodeURIComponent(p.charge_id)}`);
    if (ch.paid !== true || ch.status !== "succeeded") throw new Error(`charge ${p.charge_id} is not paid`);
    const amount = Number(ch.amount_captured ?? ch.amount);
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error(`charge ${p.charge_id}: no amount`);
    return { chargeId: p.charge_id, amountCents: amount, currency: String(ch.currency ?? "").toLowerCase() };
  }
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

  const charge = await chargeFacts(stripe, p);
  if (!/^[a-z]{3}$/.test(charge.currency)) throw new Error(`charge ${charge.chargeId}: currency ${charge.currency}`);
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

/** One step of a commission row, given where its purchase stands: void when
 *  nothing is due, the transfer when it is due and the partner can receive
 *  it, else unchanged. Answers the row after. Throws only on a failed
 *  database write or read; a Stripe refusal is logged and leaves it pending. */
export async function sendCommission(
  admin: SupabaseClient,
  stripe: StripeCall,
  row: CommissionRow,
  stage: PurchaseStage,
): Promise<CommissionRow> {
  if (row.status !== "pending" || stage === "wait") return row;
  if (stage === "void" || row.commission_cents <= 0) {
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
    transfer = (await findTransfer(stripe, row)) ?? await stripe("POST", "transfers", {
      amount: row.commission_cents,
      currency: row.currency,
      destination: partner.stripe_account_id,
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
      },
    }, { idempotencyKey: transferKey(row.id) });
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
    logEvent("transferred", { commission_id: row.id, transfer_id: transferId, commission_cents: row.commission_cents, currency: row.currency });
  }
  return done ?? (await readCommission(admin, row.purchase_kind, row.purchase_id)) ?? row;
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
    if (!(await flagOn(admin, "genesis_partners"))) return null;
    const stage = purchaseStage(p.kind, p.status);
    const row = stage === "void" ? await readCommission(admin, p.kind, p.id) : await recordCommission(admin, stripe, p);
    if (!row) return null;
    return await sendCommission(admin, stripe, row, stage);
  } catch (err) {
    logEvent("step_failed", { purchase_kind: p.kind, purchase_id: p.id, error: errorMessage(err) }, "error");
    return null;
  }
}

// ── The sweep (cron-partner-transfers-sync) ────────────────────────────────

/** How far back the sweep looks for a purchase whose commission a settle
 *  path missed. */
export const BACKFILL_DAYS = 30;

export type SyncCounts = { recorded: number; transferred: number; voided: number; waiting: number; failed: number };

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

/** Purchases of the last BACKFILL_DAYS with a code, in a state that owes a
 *  commission row, that have none. */
async function missingCommissions(admin: SupabaseClient, livemode: boolean, limit: number, nowMs: number): Promise<CommissionPurchase[]> {
  const since = new Date(nowMs - BACKFILL_DAYS * 86_400_000).toISOString();
  const [refills, places] = await Promise.all([
    admin.from(REFILL_TABLE).select(REFILL_COLUMNS)
      .not("partner_code", "is", null).eq("livemode", livemode).in("status", ["granted"])
      .gte("created_at", since).order("created_at", { ascending: true }).limit(limit),
    admin.from(PLACE_TABLE).select(PLACE_COLUMNS)
      .not("partner_code", "is", null).eq("livemode", livemode).in("status", ["paid", "creating", "created"])
      .gte("created_at", since).order("created_at", { ascending: true }).limit(limit),
  ]);
  if (refills.error) throw new Error(`${REFILL_TABLE} read: ${refills.error.message}`);
  if (places.error) throw new Error(`${PLACE_TABLE} read: ${places.error.message}`);
  const candidates = [
    ...((refills.data ?? []) as Array<Parameters<typeof fromRefillPurchase>[0]>).map(fromRefillPurchase),
    ...((places.data ?? []) as Array<Parameters<typeof fromPlaceCreate>[0]>).map(fromPlaceCreate),
  ];
  if (candidates.length === 0) return [];
  const { data: have, error } = await admin
    .from("partner_commissions")
    .select("purchase_kind, purchase_id")
    .in("purchase_id", candidates.map((c) => c.id));
  if (error) throw new Error(`partner_commissions read: ${error.message}`);
  const known = new Set(((have ?? []) as Array<{ purchase_kind: string; purchase_id: string }>).map((r) => `${r.purchase_kind}:${r.purchase_id}`));
  return candidates.filter((c) => !known.has(`${c.kind}:${c.id}`));
}

/** cron-partner-transfers-sync's work in this Stripe mode: (1) records the
 *  commission of every recent coded purchase a settle path missed, (2)
 *  steps every pending row (transfer, void or wait) against its purchase as
 *  it stands now. Off (genesis_partners), nothing. Each failure is logged
 *  and counted; one row never stops the others. */
export async function syncPartnerCommissions(
  admin: SupabaseClient,
  stripe: StripeCall,
  opts: { livemode: boolean; limit: number; nowMs?: number },
): Promise<{ skipped: "flag_off" } | SyncCounts> {
  if (!(await flagOn(admin, "genesis_partners"))) return { skipped: "flag_off" };
  const counts: SyncCounts = { recorded: 0, transferred: 0, voided: 0, waiting: 0, failed: 0 };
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
    try {
      const stage = purchaseStage(p.kind, p.status);
      const row = await recordCommission(admin, stripe, p);
      if (!row) continue;
      stepped.add(row.id);
      tally(null, await sendCommission(admin, stripe, row, stage));
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { purchase_kind: p.kind, purchase_id: p.id, error: errorMessage(err) }, "error");
    }
  }

  // 2. Every pending row, against its purchase now.
  const { data: pending, error } = await admin
    .from("partner_commissions")
    .select(COMMISSION_COLUMNS)
    .eq("status", "pending")
    .eq("livemode", opts.livemode)
    .order("created_at", { ascending: true })
    .limit(opts.limit);
  if (error) {
    counts.failed++;
    logEvent("sweep_read_failed", { step: "pending", error: error.message }, "error");
    return counts;
  }
  for (const row of (pending ?? []) as CommissionRow[]) {
    if (stepped.has(row.id)) continue;
    try {
      const purchase = await readPurchase(admin, row.purchase_kind, row.purchase_id);
      const stage: PurchaseStage = purchase ? purchaseStage(purchase.kind, purchase.status) : "void";
      tally(row.status, await sendCommission(admin, stripe, row, stage));
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { commission_id: row.id, error: errorMessage(err) }, "error");
    }
  }
  return counts;
}
