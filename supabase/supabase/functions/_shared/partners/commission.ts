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
//
// MESITA-7034: the numbers, the row's shape and the take-back rules are
// commission-rules.ts's; the charge reads and the transfer request
// commission-stripe.ts's; the cron's sweep commission-sweep.ts's. Every
// write of partner_commissions stays here (write-surface.test.ts).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagOn } from "../core/flags.ts";
import { errorMessage } from "../core/errors.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { fromStripeAmount, toStripeAmount } from "../wallet/money.ts";
import type { PartnerCommissionStatus, PartnerPurchaseKind } from "./admin.ts";
import {
  clampTakeBack,
  COMMISSION_COLUMNS,
  commissionCents,
  type CommissionPurchase,
  type CommissionRow,
  isBalanceRefusal,
  logEvent,
  type PartnerAccount,
  partnerNotReady,
  type PurchaseStage,
  purchaseStage,
  refundTakeBackCents,
  reverseKey,
  statusAfter,
  type TakeBackWhy,
  transferCents,
} from "./commission-rules.ts";
import { chargeFacts, EXPAND_BALANCE, factsOfCharge, findTransfer, postTransfer } from "./commission-stripe.ts";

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
      const now = factsOfCharge(await stripe("GET", `charges/${encodeURIComponent(row.stripe_charge_id)}`, EXPAND_BALANCE));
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

/** A commission whose payment went back, in whole or part. Answers the row
 *  after. Throws when the row is held by another runner (`busy`), on a
 *  failed database write, or on a Stripe failure that is not the balance
 *  refusal (nothing is marked owed: the caller's retry, or the cron, finishes
 *  it). */
async function reverseCommission(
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
export async function finishTakeBack(admin: SupabaseClient, stripe: StripeCall, row: CommissionRow): Promise<CommissionRow> {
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
    const now = factsOfCharge(await stripe("GET", `charges/${encodeURIComponent(row.stripe_charge_id)}`, EXPAND_BALANCE));
    if (now.currency !== row.currency) throw new Error(`commission ${row.id}: charge settles in ${now.currency}, row in ${row.currency}`);
    want = refundTakeBackCents(row, now.amountCents);
  }
  if (want <= 0 && row.status !== "pending") return { outcome: row.status, commission_id: row.id, taken_back_cents: row.taken_back_cents };
  const after = await reverseCommission(admin, stripe, row, { wantCents: want, why });
  return { outcome: after.status, commission_id: after.id, taken_back_cents: after.taken_back_cents };
}
