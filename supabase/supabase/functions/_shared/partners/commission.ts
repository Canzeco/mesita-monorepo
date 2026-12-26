// The referral commission (MESITA-5768, MESITA-7132): when a purchase paid
// with a code settles, the code's owner earns PARTNER_COMMISSION_PERCENT of
// what Stripe charged. This module writes the row and keeps its facts. It
// never moves money: a commission is paid when staff press Pay
// (commission-payout.ts), to the person's bank account.
//
//   recordCommission   the purchase's one row. The amount is what the charge
//                      put in Mesita's balance, read from Stripe. A second
//                      call finds the row and writes nothing. A referrer who
//                      paid with their own code gets no row (MESITA-6987).
//   syncCommission     reads the charge and its disputes from Stripe and
//                      writes what they say: how much was taken back, when
//                      the money is available, whether a dispute is open. It
//                      stores Stripe's state now, so the same event twice,
//                      or two out of order, end the same.
//   commissionStep     what a settle path calls. Never throws: the cron
//                      (commission-sweep.ts) tries again.
//   chargeChanged      what the platform webhook calls on a refund or a
//                      dispute. Throws, so Stripe delivers the event again.
//
// The currency is the charge's balance transaction's, not the charge's: what
// Mesita received is what it can pay half of.
//
// A refund before the payment makes the commission smaller. After it, the
// payout sent more than the person keeps, and the next one is that much
// smaller (referral_ledger). No row records the difference.
//
// Recording is behind genesis_partners. Keeping the facts of a row that
// exists is not: what was earned stays owed, and a refund is a refund.
//
// This is the partner_commissions table's one writer; payout_id alone is
// written by referral_payout_open (write-surface.test.ts).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagOn } from "../core/flags.ts";
import { errorMessage } from "../core/errors.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import type { PartnerPurchaseKind } from "./code-life.ts";
import {
  COMMISSION_COLUMNS,
  commissionCents,
  type CommissionPurchase,
  type CommissionRow,
  disputeFacts,
  fromPlaceCreate,
  fromRefillPurchase,
  logEvent,
  type PurchaseStage,
  purchaseStage,
  refundTakeBackCents,
} from "./commission-rules.ts";
import { chargeFacts, readCharge, readDisputes } from "./commission-stripe.ts";

const REFILL_TABLE = "premier_refill_purchases";
const REFILL_COLUMNS = "id, partner_code, livemode, stripe_payment_intent_id, status";
const PLACE_TABLE = "place_creation_payments";
const PLACE_COLUMNS = "id, partner_code, livemode, payment_intent_id, stripe_charge_id, status, plan_status";

/** A purchase's commission row, or null (no code, or none recorded). */
async function readCommissionOf(admin: SupabaseClient, kind: PartnerPurchaseKind, purchaseId: string): Promise<CommissionRow | null> {
  const { data, error } = await admin
    .from("partner_commissions")
    .select(COMMISSION_COLUMNS)
    .eq("purchase_kind", kind)
    .eq("purchase_id", purchaseId)
    .maybeSingle();
  if (error) throw new Error(`partner_commissions read: ${error.message}`);
  return (data as CommissionRow | null) ?? null;
}

/** The purchase a commission row is for, read now; null when it is gone. */
async function readPurchase(admin: SupabaseClient, kind: PartnerPurchaseKind, id: string): Promise<CommissionPurchase | null> {
  const [table, columns] = kind === "premier" ? [REFILL_TABLE, REFILL_COLUMNS] : [PLACE_TABLE, PLACE_COLUMNS];
  const { data, error } = await admin.from(table).select(columns).eq("id", id).maybeSingle();
  if (error) throw new Error(`${table} read: ${error.message}`);
  if (!data) return null;
  return kind === "premier"
    ? fromRefillPurchase(data as unknown as Parameters<typeof fromRefillPurchase>[0])
    : fromPlaceCreate(data as unknown as Parameters<typeof fromPlaceCreate>[0]);
}

/** The account that paid for a purchase; null when the row or its account is gone. */
async function readPayer(admin: SupabaseClient, kind: PartnerPurchaseKind, id: string): Promise<string | null> {
  const table = kind === "premier" ? REFILL_TABLE : PLACE_TABLE;
  const { data, error } = await admin.from(table).select("consumer_id").eq("id", id).maybeSingle();
  if (error) throw new Error(`${table} read: ${error.message}`);
  return (data as { consumer_id?: string | null } | null)?.consumer_id ?? null;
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
  const existing = await readCommissionOf(admin, p.kind, p.id);
  if (existing) return existing;

  const { data: codeRow, error: codeErr } = await admin
    .from("partner_codes")
    .select("partner_id, code, partner:partners(consumer_id)")
    .eq("code", p.partner_code)
    .maybeSingle();
  if (codeErr) throw new Error(`partner_codes read: ${codeErr.message}`);
  const code = codeRow as { partner_id?: string; partner?: { consumer_id?: string | null } | null } | null;
  const partnerId = code?.partner_id;
  if (!partnerId) {
    logEvent("code_unknown", { purchase_kind: p.kind, purchase_id: p.id, code: p.partner_code }, "error");
    return null;
  }
  // MESITA-6987: your own code still takes the discount, but a referrer who
  // pays with it earns nothing. "Own" is the paying account, never who owns
  // the place.
  const referrer = code?.partner?.consumer_id ?? null;
  if (referrer && referrer === (await readPayer(admin, p.kind, p.id))) {
    logEvent("own_code", { purchase_kind: p.kind, purchase_id: p.id, code: p.partner_code });
    return null;
  }

  const charge = await chargeFacts(stripe, p);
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
    available_on: charge.availableOn,
  }, { onConflict: "purchase_kind,purchase_id", ignoreDuplicates: true });
  if (error) throw new Error(`partner_commissions insert: ${error.message}`);
  const row = await readCommissionOf(admin, p.kind, p.id);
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

// ── The facts ──────────────────────────────────────────────────────────────

const time = (at: string | null) => (at ? Date.parse(at) : null);

type Facts = Partial<Pick<CommissionRow, "final_at" | "available_on" | "disputed_at">> & { taken_back_cents: number };

/** Writes what changed. taken_back_cents only goes up: the write holds only
 *  while the row still has less. disputed_at moves only from the value that
 *  was read, so an answer Stripe gave before a dispute opened never clears
 *  it. The row after. */
async function write(admin: SupabaseClient, row: CommissionRow, facts: Facts): Promise<CommissionRow> {
  const updated_at = new Date().toISOString();
  const table = () => admin.from("partner_commissions");
  const want = Math.max(0, Math.min(row.commission_cents, facts.taken_back_cents));
  const steps = [
    want > row.taken_back_cents
      ? table().update({ taken_back_cents: want, updated_at }).eq("id", row.id).lt("taken_back_cents", want)
      : null,
    facts.disputed_at !== undefined && time(facts.disputed_at) !== time(row.disputed_at)
      ? row.disputed_at === null
        ? table().update({ disputed_at: facts.disputed_at, updated_at }).eq("id", row.id).is("disputed_at", null)
        : table().update({ disputed_at: facts.disputed_at, updated_at }).eq("id", row.id).eq("disputed_at", row.disputed_at)
      : null,
    // Always: updated_at is when the row was last looked at (the cron's turn).
    table().update({
      updated_at,
      ...(facts.available_on ? { available_on: facts.available_on } : {}),
      ...(facts.final_at && !row.final_at ? { final_at: facts.final_at } : {}),
    }).eq("id", row.id),
  ];
  for (const step of steps) {
    if (!step) continue;
    const { error } = await step;
    if (error) throw new Error(`partner_commissions update: ${error.message}`);
  }
  const after = await readCommissionOf(admin, row.purchase_kind, row.purchase_id);
  if (!after) throw new Error(`commission ${row.id}: gone`);
  if (after.taken_back_cents !== row.taken_back_cents) {
    logEvent("taken_back", { commission_id: row.id, from_cents: row.taken_back_cents, to_cents: after.taken_back_cents, currency: row.currency, payout_id: row.payout_id });
  }
  if (after.disputed_at !== row.disputed_at) logEvent(after.disputed_at ? "on_hold" : "hold_ended", { commission_id: row.id });
  return after;
}

/** The commission brought up to what Stripe and its purchase say now. Void:
 *  it goes back whole. Otherwise the charge says how much was refunded and
 *  when the money is available, and its disputes say whether it waits (one
 *  open) or goes back whole (one lost). `disputed`: a dispute event named
 *  this charge, so its list is read even if the charge does not say so yet.
 *  Throws when Stripe cannot be read or a write fails. */
export async function syncCommission(
  admin: SupabaseClient,
  stripe: StripeCall,
  row: CommissionRow,
  stage: PurchaseStage | null,
  opts: { disputed?: boolean } = {},
): Promise<CommissionRow> {
  if (stage === "void") return await write(admin, row, { taken_back_cents: row.commission_cents });
  if (!row.stripe_charge_id) throw new Error(`commission ${row.id}: no charge`);
  const charge = await readCharge(stripe, row.stripe_charge_id);
  if (charge.currency !== row.currency) throw new Error(`commission ${row.id}: charge settles in ${charge.currency}, row in ${row.currency}`);
  const list = charge.disputed || opts.disputed || row.disputed_at ? await readDisputes(stripe, row.stripe_charge_id) : [];
  if (opts.disputed && list.length === 0) throw new Error(`commission ${row.id}: Stripe lists no dispute yet`);
  const dispute = disputeFacts(list);
  return await write(admin, row, {
    taken_back_cents: dispute.state === "lost" ? row.commission_cents : refundTakeBackCents(row, charge.amountCents),
    disputed_at: dispute.since,
    available_on: charge.availableOn,
    ...(stage === "due" ? { final_at: new Date().toISOString() } : {}),
  });
}

/** syncCommission with the purchase read now. A purchase that is gone takes
 *  the commission back. */
export async function refreshCommission(admin: SupabaseClient, stripe: StripeCall, row: CommissionRow): Promise<CommissionRow> {
  const p = await readPurchase(admin, row.purchase_kind, row.purchase_id);
  return await syncCommission(admin, stripe, row, p ? purchaseStage(p.kind, p.status, p.plan_status) : "void");
}

// ── What calls it ──────────────────────────────────────────────────────────

/** A settle path's step: record the purchase's commission if it has none,
 *  then bring it up to date. With genesis_partners off nothing is recorded.
 *  Never throws: a failure is logged and the cron tries again. */
export async function commissionStep(admin: SupabaseClient, stripe: StripeCall, p: CommissionPurchase): Promise<CommissionRow | null> {
  if (!p.partner_code) return null;
  try {
    const stage = purchaseStage(p.kind, p.status, p.plan_status);
    const row = (await readCommissionOf(admin, p.kind, p.id)) ??
      (stage !== "void" && (await flagOn(admin, "genesis_partners")) ? await recordCommission(admin, stripe, p) : null);
    return row ? await syncCommission(admin, stripe, row, stage) : null;
  } catch (err) {
    logEvent("step_failed", { purchase_kind: p.kind, purchase_id: p.id, error: errorMessage(err) }, "error");
    return null;
  }
}

/** The platform webhook's step on a refund or a dispute of a purchase's
 *  charge. Null when the purchase has no commission; else the row after.
 *  Throws when the work could not finish (the event answers 5xx and Stripe
 *  delivers it again). */
export async function chargeChanged(
  admin: SupabaseClient,
  stripe: StripeCall,
  kind: PartnerPurchaseKind,
  purchaseId: string,
  why: "refund" | "dispute",
): Promise<CommissionRow | null> {
  const row = await readCommissionOf(admin, kind, purchaseId);
  return row ? await syncCommission(admin, stripe, row, null, { disputed: why === "dispute" }) : null;
}
