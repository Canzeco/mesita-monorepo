// The Stripe Connect receiver's rules (MESITA-3305, W2b). The Edge Function
// webhook-stripe-event is the thin door: it caps the body, checks
// the secret and the signature, parses, and hands the event here. This
// module decides what an event means and answers by failure class, so the
// fixtures in connect-events.test.ts run it with a fake database and a
// fake Stripe.
//
//   the signature     HMAC-SHA256 over `${t}.${raw}` with the endpoint
//                     secret, constant-time compare, 300-second tolerance
//   the replay guard  stripe_connect_events: inserted first with
//                     processed_at null, set when the work committed; a
//                     duplicate id whose work finished is a replay (200,
//                     ignored); on a 5xx the row is deleted, so Stripe's
//                     retry runs the work. A duplicate whose row is still
//                     unprocessed and older than EVENT_STALE_MS is no replay,
//                     whatever its type (MESITA-5644, MESITA-5874): the
//                     delivery before it died part-way, so the retry takes
//                     the row and runs the work again, finishing the half
//                     that is missing (every RPC is replay-safe). A fresh
//                     unprocessed row is a delivery working now: 409, so
//                     Stripe comes back (duplicateVerdict)
//   the answers       200 {ok, ignored: unknown_account | livemode | replay |
//                     unhandled}; 409 replay_in_progress; 500 settle_failed {code, event_id, account,
//                     error} when an RPC or the database failed, so Stripe
//                     retries; a known account with a completed session that
//                     names no row of ours is a 500 too
//   disputes          only a lost charge.dispute.closed moves money: the
//                     charge's current amount_refunded is read from Stripe
//                     on the place's account and amount_refunded + the
//                     disputed amount goes to the same refund RPCs with
//                     p_reason dispute_lost (MESITA-3460); created, won and
//                     warning_closed move none
//   a dispute's hold  (MESITA-5578) on a voucher purchase, created holds the
//                     guest's credit at the place up to the purchase's face
//                     value (wallet_dispute_hold_open); closed and not lost
//                     releases it, lost ends it after the refund RPC's
//                     reversal (wallet_dispute_hold_close). A balance hold,
//                     one row per dispute id, never lot tracking; both RPCs
//                     are replay-safe and a failure answers 500. The held
//                     amount is worked out by wallet_balance at read time
//                     (MESITA-5644), so the reversal itself lowers it: a
//                     lost dispute freezes nothing between its two RPCs
//   every log line    carries event.id and event.account
//   a basket          (MESITA-3841) several purchase rows on one PaymentIntent:
//                     payment_intent.* credits or releases every row; what a
//                     refund or a lost dispute took is spread over the rows
//                     in order (spreadGone), each row's cumulative share to
//                     the refund RPC; a single row reads exactly as before
//   Mesita's fee      (MESITA-5609) after a refund or a lost dispute on a
//                     voucher charge that carried it, what Stripe returned
//                     of the fee is read from Stripe and written on the rows
//                     (fee.ts recordFeeReturned). A refund the place made on
//                     its own Stripe account and a lost dispute return none,
//                     so none is recorded; a charge with no fee reads nothing.
//                     On a lost dispute the fee is read last, after the hold
//                     ended (MESITA-5839). A fee returned by hand in Stripe's
//                     dashboard is Mesita's own webhook's to record
//                     (premier/platform-events.ts, application_fee.refunded)
//   a partner         (MESITA-5722) an account in partners, not in
//                     place_payment_accounts: account.updated re-reads it
//                     from Stripe and sets payouts_ready (partnerEvent);
//                     every other type is ignored partner_account

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { tellPlace } from "../business/place-live.ts";
import { runInBackground } from "../core/background.ts";
import { sendCreditArrivedPush } from "./credit-push.ts";
import { snapshotFromStripe, updateAccountByStripeId } from "../business/payments.ts";
import { correctFeeMark, purchasesByPaymentIntent, purchaseStore, recheckLimitAfterCredit, recordPayWith, spreadGone } from "./purchase-pi.ts";
import { expireOpenPurchase, flagPurchaseDispute } from "./purchases.ts";
import { registerAndStamp } from "../business/pm-domains.ts";
import { releasePayment, settlePaidPayment } from "../bills/settle-payment.ts";
import { timingSafeEqual } from "../core/timing-safe-equal.ts";
import { type StripeCall } from "../integrations/stripe/stripe.ts";
import { fromStripeAmount } from "./money.ts";
import { billStripeFeeStore, recordStripeFee, stripeFeeStore } from "./stripe-fee.ts";
import { type FeeLedgerRow, recordFeeReturned } from "./fee.ts";
import { availableAtFor, type CreditPart } from "./wallet.ts";
import { errorMessage } from "../core/errors.ts";
import { applyPartnerAccountUpdate, partnerByAccount, type PartnerRow } from "../partners/connect.ts";

export const SIGNATURE_TOLERANCE_SEC = 300;
/** Stripe's events are a few KB; anything past this is not Stripe. */
export const MAX_BODY_BYTES = 64 * 1024;

export const CONNECT_EVENT_TYPES = [
  "checkout.session.completed",
  "checkout.session.expired",
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.closed",
  "account.updated",
  // MESITA-3568: an in-app card part (Pay at the table) settles by its
  // PaymentIntent. Pato enables these three on the Connect endpoint.
  "payment_intent.succeeded",
  "payment_intent.canceled",
  "payment_intent.payment_failed",
  // MESITA-3856: a guest card held for the waiter (manual capture).
  "payment_intent.amount_capturable_updated",
] as const;

// ── The signature ──────────────────────────────────────────────────────────

/** `t=...,v1=...,v1=...` → the timestamp and every v1 signature. */
export function parseSignatureHeader(header: string | null): { t: number; v1: string[] } | null {
  if (!header) return null;
  let t: number | null = null;
  const v1: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.trim().split("=", 2);
    if (k === "t" && /^\d+$/.test(v ?? "")) t = Number(v);
    else if (k === "v1" && /^[0-9a-f]{64}$/i.test(v ?? "")) v1.push(v.toLowerCase());
  }
  return t === null || v1.length === 0 ? null : { t, v1 };
}

async function hmacHex(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Signs a raw body the way Stripe does; the tests build fixtures with it. */
export async function signPayload(secret: string, raw: string, tSec: number): Promise<string> {
  return `t=${tSec},v1=${await hmacHex(secret, `${tSec}.${raw}`)}`;
}

export type SignatureVerdict = { ok: true } | { ok: false; code: "bad_signature" | "stale_event" };

/** The gate: a malformed header or no matching v1 is bad_signature; a good
 *  signature older than the tolerance is stale_event (the body is Stripe's,
 *  but a replay this old is not trusted). */
export async function verifyStripeSignature(
  raw: string,
  header: string | null,
  secret: string,
  nowSec: number,
  toleranceSec: number = SIGNATURE_TOLERANCE_SEC,
): Promise<SignatureVerdict> {
  const parsed = parseSignatureHeader(header);
  if (!parsed) return { ok: false, code: "bad_signature" };
  const want = await hmacHex(secret, `${parsed.t}.${raw}`);
  if (!parsed.v1.some((got) => timingSafeEqual(got, want))) return { ok: false, code: "bad_signature" };
  if (Math.abs(nowSec - parsed.t) > toleranceSec) return { ok: false, code: "stale_event" };
  return { ok: true };
}

// ── The event ──────────────────────────────────────────────────────────────

export type ConnectEvent = {
  id: string;
  type: string;
  account?: string;
  livemode?: boolean;
  created?: number;
  data?: { object?: Record<string, unknown> };
};

export function isConnectEvent(v: unknown): v is ConnectEvent {
  const e = v as ConnectEvent | null;
  return !!e && typeof e === "object" && typeof e.id === "string" && e.id.startsWith("evt_") && typeof e.type === "string";
}

export type EventAnswer = { status: number; body: Record<string, unknown> };

export type EventDeps = {
  admin: SupabaseClient;
  /** Mesita's own key: a disputed charge is read with the place's account
   *  as Stripe-Account. */
  stripe: StripeCall;
  /** The key's universe; an event from the other one is acknowledged and ignored. */
  livemode: boolean;
  /** The clock the replay guard's window reads; Date.now() when unset. */
  nowMs?: number;
};

function ignored(reason: string): EventAnswer {
  return { status: 200, body: { ok: true, ignored: reason } };
}

/** The whole decision for one verified event. */
export async function handleConnectEvent(deps: EventDeps, event: ConnectEvent): Promise<EventAnswer> {
  const tag = JSON.stringify({ event_id: event.id, account: event.account ?? null, type: event.type });
  if (typeof event.livemode === "boolean" && event.livemode !== deps.livemode) {
    console.log("[connect-events] livemode", tag);
    return ignored("livemode");
  }
  if (!(CONNECT_EVENT_TYPES as readonly string[]).includes(event.type)) {
    console.log("[connect-events] unhandled", tag);
    return ignored("unhandled");
  }
  if (!event.account) {
    console.log("[connect-events] no_account", tag);
    return ignored("unknown_account");
  }

  // The account must be one of ours.
  const { data: acct, error: acctErr } = await deps.admin
    .from("place_payment_accounts")
    .select("place_id, stripe_account_id, livemode, last_event_created")
    .eq("stripe_account_id", event.account)
    .maybeSingle();
  if (acctErr) {
    console.error("[connect-events] account_read", tag, acctErr.message);
    return failed(event, "account_read", acctErr.message);
  }
  if (!acct) return await partnerEvent(deps, event, tag);

  // The replay guard: inserted before the work, deleted on a failure. A
  // duplicate of a row left unprocessed (dead or failed) is taken and run
  // again, whatever its type (duplicateVerdict).
  const nowMs = deps.nowMs ?? Date.now();
  const { error: insErr } = await deps.admin.from("stripe_connect_events").insert({
    id: event.id,
    account: event.account,
    type: event.type,
    created: event.created ?? Math.floor(nowMs / 1000),
  });
  if (insErr) {
    if (insErr.code !== "23505") {
      console.error("[connect-events] event_insert", tag, insErr.message);
      return failed(event, "event_insert", insErr.message);
    }
    // MESITA-5644, MESITA-5874: a delivery that died part-way left its row
    // unprocessed. Stripe's retry is then no replay: it runs the work again.
    const verdict = await duplicateVerdict(deps.admin, "stripe_connect_events", event.id, nowMs);
    if (verdict === "unreadable") {
      console.error("[connect-events] event_read", tag);
      return failed(event, "event_read", "the event's row could not be read");
    }
    if (verdict === "replay") {
      console.log("[connect-events] replay", tag);
      return ignored("replay");
    }
    if (verdict === "in_progress") {
      console.log("[connect-events] replay_in_progress", tag);
      return inProgress(event.id);
    }
    console.log("[connect-events] replay_unfinished", tag);
  }

  let answer: EventAnswer;
  try {
    answer = await dispatch(deps, event, acct as { place_id: string; last_event_created: number | null }, tag);
  } catch (err) {
    const message = errorMessage(err);
    console.error("[connect-events] settle_failed", tag, message);
    await forget(deps.admin, event.id);
    return failed(event, "settle_failed", message);
  }
  if (answer.status >= 500) {
    await forget(deps.admin, event.id);
    return answer;
  }
  const { error: doneErr } = await deps.admin.from("stripe_connect_events").update({ processed_at: new Date().toISOString() }).eq("id", event.id);
  if (doneErr) console.error("[connect-events] processed_at", tag, doneErr.message);
  console.log("[connect-events] done", tag, JSON.stringify(answer.body));
  return answer;
}

/** An event for an account that is no place's (MESITA-5722): a partner's
 *  account (partners.stripe_account_id) takes account.updated only, which
 *  re-reads the account from Stripe and sets payouts_ready
 *  (partners/connect.ts). It needs no replay guard: the work is a fresh read
 *  of Stripe's state, so a repeat or a late delivery writes the truth again.
 *  Any other event for a partner's account is acknowledged and ignored; an
 *  account that is neither is unknown_account, as before. */
async function partnerEvent(deps: EventDeps, event: ConnectEvent, tag: string): Promise<EventAnswer> {
  let partner: PartnerRow | null;
  try {
    partner = await partnerByAccount(deps.admin, event.account as string);
  } catch (err) {
    console.error("[connect-events] partner_read", tag, errorMessage(err));
    return failed(event, "partner_read", errorMessage(err));
  }
  if (!partner) {
    console.log("[connect-events] unknown_account", tag);
    return ignored("unknown_account");
  }
  if (event.type !== "account.updated") {
    console.log("[connect-events] partner_unhandled", tag);
    return ignored("partner_account");
  }
  try {
    const { payouts_ready } = await applyPartnerAccountUpdate(deps.admin, deps.stripe, partner);
    console.log("[connect-events] partner_account_updated", tag, JSON.stringify({ partner_id: partner.id, payouts_ready }));
    return { status: 200, body: { ok: true, partner_id: partner.id, outcome: "partner_account_updated", payouts_ready } };
  } catch (err) {
    console.error("[connect-events] partner_update_failed", tag, errorMessage(err));
    return failed(event, "partner_update_failed", errorMessage(err));
  }
}

/** How long an attempt at an event's work may run before its row is read as
 *  dead (MESITA-5874). Past an Edge Function's longest run (400 s), so a
 *  delivery still working is never run twice. */
export const EVENT_STALE_MS = 10 * 60 * 1000;

/** What a duplicate event id means, read from its replay row:
 *    replay       the work finished (processed_at set): 200, nothing runs
 *    in_progress  unprocessed, its attempt started inside EVENT_STALE_MS and
 *                 recorded no failure: another delivery is on it now. Not a
 *                 2xx, so Stripe comes back: if that attempt dies, the next
 *                 delivery runs the work
 *    rerun        unprocessed and its attempt is dead (older than the window,
 *                 or it recorded a failure, last_error): this delivery took
 *                 the row with one conditional UPDATE (received_at = now), so
 *                 of two at once one runs and the other is in_progress
 *    unreadable   the row could not be read, or is gone (a failed delivery
 *                 deleted it this moment): 500, Stripe retries
 *  Shared by both receivers; only stripe_platform_events has last_error. */
export async function duplicateVerdict(
  admin: SupabaseClient,
  table: "stripe_connect_events" | "stripe_platform_events",
  eventId: string,
  nowMs: number,
): Promise<"replay" | "in_progress" | "rerun" | "unreadable"> {
  const withError = table === "stripe_platform_events";
  const columns: string = withError ? "processed_at, received_at, last_error" : "processed_at, received_at";
  const { data, error } = await admin.from(table).select(columns).eq("id", eventId).maybeSingle();
  if (error || !data) return "unreadable";
  const row = data as unknown as { processed_at: string | null; received_at: string | null; last_error?: string | null };
  if (row.processed_at !== null) return "replay";
  const cutoff = new Date(nowMs - EVENT_STALE_MS).toISOString();
  const startedMs = row.received_at ? Date.parse(row.received_at) : NaN;
  const dead = (withError && !!row.last_error) || (Number.isFinite(startedMs) && startedMs < nowMs - EVENT_STALE_MS);
  if (!dead) return "in_progress";

  const take: Record<string, unknown> = { received_at: new Date(nowMs).toISOString() };
  if (withError) take.last_error = null;
  let q = admin.from(table).update(take).eq("id", eventId).is("processed_at", null);
  q = withError ? q.or(`last_error.not.is.null,received_at.lt.${cutoff}`) : q.lt("received_at", cutoff);
  const { data: took, error: takeErr } = await q.select("id");
  if (takeErr) return "unreadable";
  return (took ?? []).length > 0 ? "rerun" : "in_progress";
}

/** A duplicate of an event another delivery is working on right now. */
export function inProgress(eventId: string): EventAnswer {
  return { status: 409, body: { ok: false, code: "replay_in_progress", event_id: eventId } };
}

async function forget(admin: SupabaseClient, eventId: string): Promise<void> {
  const { error } = await admin.from("stripe_connect_events").delete().eq("id", eventId);
  if (error) console.error("[connect-events] event_delete", eventId, error.message);
}

function failed(event: ConnectEvent, code: string, error: string): EventAnswer {
  return { status: 500, body: { ok: false, code: "settle_failed", reason: code, event_id: event.id, account: event.account ?? null, error } };
}

type LedgerRow = { kind: "purchase" | "payment"; id: string };

/** The ledger row a session names: metadata first, the stored session id
 *  second (a completed event can arrive before the id is stored). */
async function resolveSession(admin: SupabaseClient, session: Record<string, unknown>): Promise<LedgerRow | null> {
  const meta = (session.metadata ?? {}) as Record<string, unknown>;
  if (typeof meta.payment_id === "string") return { kind: "payment", id: meta.payment_id };
  if (typeof meta.purchase_id === "string") return { kind: "purchase", id: meta.purchase_id };
  const sessionId = typeof session.id === "string" ? session.id : null;
  if (!sessionId) return null;
  const [p, y] = await Promise.all([
    admin.from("wallet_purchases").select("id").eq("stripe_checkout_session_id", sessionId).maybeSingle(),
    admin.from("wallet_payments").select("id").eq("stripe_checkout_session_id", sessionId).maybeSingle(),
  ]);
  if (p.error) throw new Error(`purchases_read: ${p.error.message}`);
  if (y.error) throw new Error(`payments_read: ${y.error.message}`);
  if (p.data) return { kind: "purchase", id: (p.data as { id: string }).id };
  if (y.data) return { kind: "payment", id: (y.data as { id: string }).id };
  return null;
}

/** The ledger row that owns a PaymentIntent: a purchase (a basket's lead,
 *  MESITA-3841) or a payment. */
async function rowByPaymentIntent(admin: SupabaseClient, pi: string): Promise<LedgerRow | null> {
  const [p, y] = await Promise.all([
    admin.from("wallet_purchases").select("id").eq("stripe_payment_intent_id", pi).is("basket_lead_id", null).maybeSingle(),
    admin.from("wallet_payments").select("id").eq("stripe_payment_intent_id", pi).maybeSingle(),
  ]);
  if (p.error) throw new Error(`purchases_read: ${p.error.message}`);
  if (y.error) throw new Error(`payments_read: ${y.error.message}`);
  if (p.data) return { kind: "purchase", id: (p.data as { id: string }).id };
  if (y.data) return { kind: "payment", id: (y.data as { id: string }).id };
  return null;
}

/** The payment a Mesita PaymentIntent pays: metadata.payment_id first,
 *  then the stored PI id (MESITA-3568). */
async function paymentForIntent(
  admin: SupabaseClient,
  meta: Record<string, unknown>,
  piId: string,
): Promise<{ id: string; sessionId: string | null } | null> {
  const cols = "id, stripe_checkout_session_id";
  const byMeta = typeof meta.payment_id === "string" && /^[0-9a-f-]{36}$/i.test(meta.payment_id)
    ? await admin.from("wallet_payments").select(cols).eq("id", meta.payment_id).maybeSingle()
    : null;
  if (byMeta?.error) throw new Error(`payments_read: ${byMeta.error.message}`);
  let data = byMeta?.data ?? null;
  if (!data) {
    const byPi = await admin.from("wallet_payments").select(cols).eq("stripe_payment_intent_id", piId).maybeSingle();
    if (byPi.error) throw new Error(`payments_read: ${byPi.error.message}`);
    data = byPi.data;
  }
  if (!data) return null;
  const r = data as { id: string; stripe_checkout_session_id: string | null };
  return { id: r.id, sessionId: r.stripe_checkout_session_id };
}

function idOfField(v: unknown): string | null {
  if (typeof v === "string") return v || null;
  if (v && typeof v === "object") return String((v as { id?: unknown }).id ?? "") || null;
  return null;
}

/** What the ledger must count as gone from a charge: Stripe's cumulative
 *  amount_refunded plus what lost disputes took, never past the charge. */
function goneCents(charge: Record<string, unknown>, refunded: number, lost: number): number {
  // Stripe's whole yen back to the ledger's hundredths (MESITA-3923).
  const cur = typeof charge.currency === "string" ? charge.currency : null;
  const total = fromStripeAmount(refunded + lost, cur);
  return typeof charge.amount === "number" ? Math.min(fromStripeAmount(charge.amount, cur), total) : total;
}

/** The refund RPC for a ledger row; an error or a refusal throws, so the
 *  event answers 500 and Stripe retries. The RPC is the last write. */
async function refundRow(
  admin: SupabaseClient,
  row: LedgerRow,
  amount: number,
  reason?: "dispute_lost",
): Promise<{ ok?: boolean; outcome?: string; code?: string; status?: string }> {
  const fn = row.kind === "purchase" ? "wallet_refund_purchase" : "wallet_refund_payment";
  const idArg = row.kind === "purchase" ? "p_purchase_id" : "p_payment_id";
  const args: Record<string, unknown> = { [idArg]: row.id, p_amount_refunded: amount };
  if (reason) args.p_reason = reason;
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  const res = data as { ok?: boolean; outcome?: string; code?: string; status?: string } | null;
  if (!res?.ok) throw new Error(`${fn}: ${res?.code ?? "unknown"}`);
  return res;
}

/** What is gone from a charge, on its ledger rows. A payment or a single
 *  purchase: one RPC, as always. A basket (MESITA-3841): the cumulative gone
 *  amount spread over its rows in order, one RPC per row with a share. */
async function refundGone(
  admin: SupabaseClient,
  row: LedgerRow,
  pi: string,
  gone: number,
  reason?: "dispute_lost",
): Promise<{ outcome?: string; status?: string; basket?: number }> {
  if (row.kind === "purchase") {
    const rows = await purchasesByPaymentIntent(admin, pi);
    if (rows.length > 1) {
      let status: string | undefined;
      for (const share of spreadGone(rows, gone)) {
        if (share.cents <= 0) continue;
        const res = await refundRow(admin, { kind: "purchase", id: share.id }, share.cents, reason);
        if (share.id === row.id || status === undefined) status = res.status;
      }
      return { outcome: "applied", status, basket: rows.length };
    }
  }
  return await refundRow(admin, row, gone, reason);
}

/** What Stripe returned of Mesita's fee on a voucher charge, written on its
 *  rows (MESITA-5609). `feeRef` is the charge's application_fee: none (every
 *  charge while collect_fee is off) reads nothing, here or at Stripe. A
 *  failure throws: the event answers 500 and Stripe retries. */
async function feeReturned(deps: EventDeps, row: LedgerRow, pi: string, feeRef: unknown): Promise<{ fee_returned_cents?: number }> {
  if (row.kind !== "purchase" || !idOfField(feeRef)) return {};
  const rows = await purchasesByPaymentIntent<FeeLedgerRow & { amount_cents: number }>(
    deps.admin,
    pi,
    "id, amount_cents, application_fee_cents, fee_collected, currency",
  );
  const cents = await recordFeeReturned(deps.admin, deps.stripe, feeRef, rows);
  return cents === null ? {} : { fee_returned_cents: cents };
}

/** The purchase rows a dispute's PaymentIntent names (a basket: several). */
type DisputedPurchase = { id: string; amount_cents: number; voucher: string | null };

/** The hold on the guest's credit while a purchase is disputed (MESITA-5578).
 *  Open: charge.dispute.created holds min(the guest's credit at the place,
 *  the purchase's face value). Close: released when the dispute closed and
 *  was not lost, ended when it was lost (after the reversal). SQL decides the
 *  amount under the wallet's lock and is replay-safe by the dispute's id. An
 *  error or a refusal throws: the event answers 500 and Stripe retries. */
async function disputeHold(
  admin: SupabaseClient,
  disputeId: string,
  pi: string,
  close?: "released" | "ended",
): Promise<{ outcome?: string; held_cents?: number; freed_cents?: number }> {
  const fn = close ? "wallet_dispute_hold_close" : "wallet_dispute_hold_open";
  const args: Record<string, unknown> = { p_dispute_id: disputeId, p_payment_intent: pi };
  if (close) args.p_outcome = close;
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  const res = data as { ok?: boolean; code?: string; outcome?: string; held_cents?: number; freed_cents?: number } | null;
  if (!res?.ok) throw new Error(`${fn}: ${res?.code ?? "unknown"}`);
  return res;
}

/** Flags every voucher purchase on this PaymentIntent with Stripe's own
 *  dispute status, win or lose, open or closed (MESITA-5138) — so Admin
 *  sees a dispute the moment Stripe opens it, not only once a lost one
 *  moves money. A basket's followers share the lead's PI and are flagged
 *  too, like a refund's spread. Never writes a non-voucher (wallet_payments)
 *  row. A read or write failure throws: the event is retried. */
async function flagVoucherDispute(admin: SupabaseClient, rows: DisputedPurchase[], status: string, createdSec: number | undefined): Promise<void> {
  const ids = rows.filter((r) => r.voucher).map((r) => r.id);
  if (ids.length === 0) return;
  const disputedAt = typeof createdSec === "number" ? new Date(createdSec * 1000).toISOString() : new Date().toISOString();
  const { error } = await flagPurchaseDispute(admin, ids, status, disputedAt);
  if (error) throw new Error(`voucher_dispute_flag: ${error.message}`);
}

/** The disputed amount Stripe has closed as lost on a charge (a charge
 *  carries at most one dispute; the sum is defensive). A read failure
 *  throws: the event is retried. */
async function lostDisputeCents(stripe: StripeCall, account: string, chargeId: string): Promise<number> {
  const list = await stripe("GET", "disputes", { charge: chargeId, limit: 10 }, { stripeAccount: account });
  const data = Array.isArray(list.data) ? (list.data as Record<string, unknown>[]) : [];
  return data.reduce((sum, d) => sum + (d.status === "lost" && typeof d.amount === "number" ? d.amount : 0), 0);
}

function paymentIntentOf(obj: Record<string, unknown>): string | null {
  const pi = obj.payment_intent;
  if (typeof pi === "string") return pi;
  if (pi && typeof pi === "object") return String((pi as { id?: unknown }).id ?? "") || null;
  return null;
}

async function dispatch(
  deps: EventDeps,
  event: ConnectEvent,
  acct: { place_id: string; last_event_created: number | null },
  tag: string,
): Promise<EventAnswer> {
  const obj = event.data?.object ?? {};
  const { admin } = deps;

  switch (event.type) {
    case "checkout.session.completed": {
      const row = await resolveSession(admin, obj);
      if (!row) {
        // Ours by account, not by any row: Stripe retries while the id is
        // being stored; the cron is the floor under it.
        console.error("[connect-events] unresolved_session", tag, String(obj.id ?? ""));
        return failed(event, "unresolved_session", `no ledger row for ${String(obj.id ?? "")}`);
      }
      if (obj.payment_status !== "paid") {
        console.log("[connect-events] completed_unpaid", tag, row.id);
        return { status: 200, body: { ok: true, ignored: "unpaid", [`${row.kind}_id`]: row.id } };
      }
      const pi = paymentIntentOf(obj);
      if (row.kind === "payment") {
        const outcome = await settlePaidPayment(admin, row.id, pi);
        return { status: 200, body: { ok: true, payment_id: row.id, outcome } };
      }
      const { data, error } = await admin.rpc("wallet_credit_purchase", {
        p_purchase_id: row.id,
        p_payment_intent: pi,
        p_available_at: availableAtFromSession(obj, event.created, undefined, "paid"),
        p_bonus_available_at: availableAtFromSession(obj, event.created, undefined, "bonus"),
      });
      if (error) throw new Error(`wallet_credit_purchase: ${error.message}`);
      const res = data as { ok?: boolean; outcome?: string; code?: string } | null;
      if (!res?.ok) throw new Error(`wallet_credit_purchase: ${res?.code ?? "unknown"}`);
      // MESITA-5806: the place's open Monitor shows the new voucher.
      if (res.outcome !== "already_paid") {
        await tellPlace(admin, "voucher", row.id);
        // MESITA-5757: the guest's phone hears that the credit arrived.
        runInBackground(sendCreditArrivedPush(admin, res));
        // MESITA-5134: the Credits Limit again, as on every credit path.
        await recheckLimitAfterCredit(admin, row.id);
      }
      // MESITA-5603: Stripe's own fee on the charge, by the one writer.
      if (pi) await recordStripeFee(stripeFeeStore(admin), deps.stripe, { paymentIntent: pi, account: event.account as string });
      return { status: 200, body: { ok: true, purchase_id: row.id, outcome: res.outcome ?? "credited" } };
    }

    case "checkout.session.expired": {
      const row = await resolveSession(admin, obj);
      if (!row) {
        console.log("[connect-events] expired_unknown", tag, String(obj.id ?? ""));
        return { status: 200, body: { ok: true, ignored: "unknown_session" } };
      }
      if (row.kind === "payment") {
        await releasePayment(admin, row.id, "expired");
        return { status: 200, body: { ok: true, payment_id: row.id, outcome: "expired" } };
      }
      const { error } = await expireOpenPurchase(admin, row.id);
      if (error) throw new Error(`wallet_expire: ${error.message}`);
      return { status: 200, body: { ok: true, purchase_id: row.id, outcome: "expired" } };
    }

    case "charge.refunded": {
      const pi = paymentIntentOf(obj);
      const amountRefunded = typeof obj.amount_refunded === "number" ? obj.amount_refunded : null;
      if (!pi || amountRefunded === null) {
        console.log("[connect-events] refund_shape", tag);
        return { status: 200, body: { ok: true, ignored: "refund_shape" } };
      }
      const row = await rowByPaymentIntent(admin, pi);
      if (!row) {
        console.log("[connect-events] refund_unknown", tag, pi);
        return { status: 200, body: { ok: true, ignored: "unknown_charge" } };
      }
      // A refund after a lost dispute: Stripe's amount_refunded does not
      // count what the dispute took, so the ledger adds it back, or the
      // refund would read as already applied (MESITA-3460).
      const chargeId = idOfField(obj.id);
      const lost = obj.disputed === true && chargeId ? await lostDisputeCents(deps.stripe, event.account as string, chargeId) : 0;
      // On a charge with no fee at it, the refund RPC also writes the
      // refunded share of Mesita's fee (MESITA-3461).
      const res = await refundGone(admin, row, pi, goneCents(obj, amountRefunded, lost));
      // MESITA-5609: on a charge that carried the fee, what Stripe returned
      // of it, whoever made the refund: Mesita's own returned its share, one
      // made on the place's Stripe account returned none. After the refund
      // RPC and on every delivery, so a retry still records it.
      const fee = await feeReturned(deps, row, pi, obj.application_fee);
      // MESITA-5806: the place's open Monitor shows the refund.
      if ((res.outcome ?? "applied") === "applied") await tellPlace(admin, row.kind === "purchase" ? "voucher" : "payment", row.id);
      return {
        status: 200,
        body: {
          ok: true,
          [`${row.kind}_id`]: row.id,
          outcome: res.outcome ?? "applied",
          status: res.status ?? null,
          ...(res.basket ? { basket: res.basket } : {}),
          ...fee,
        },
      };
    }

    case "charge.dispute.created":
    case "charge.dispute.closed": {
      const disputeStatus = typeof obj.status === "string" ? obj.status : null;
      const chargeId = idOfField(obj.charge);
      // MESITA-5138: a dispute object carries its own payment_intent; flag
      // every voucher purchase sharing it with Stripe's status, whatever it
      // is — this runs before the early return below, so Admin sees it the
      // moment it opens, win or lose.
      const disputePi = paymentIntentOf(obj);
      const disputeId = typeof obj.id === "string" && obj.id ? obj.id : null;
      const purchases = disputePi ? await purchasesByPaymentIntent<DisputedPurchase>(admin, disputePi, "id, amount_cents, voucher") : [];
      if (disputeStatus) await flagVoucherDispute(admin, purchases, disputeStatus, event.created);
      // MESITA-5578: the hold on the guest's credit, only where the dispute's
      // PaymentIntent names a purchase of ours (a bill's payment holds none).
      const holdPi = disputeId && disputePi && purchases.length > 0 ? disputePi : null;
      if (event.type === "charge.dispute.created" || disputeStatus !== "lost") {
        // Opened, won or warning_closed: Stripe holds the money; no credit
        // moves here. Opened holds the guest's credit; closed gives it back.
        const hold = holdPi
          ? await disputeHold(admin, disputeId as string, holdPi, event.type === "charge.dispute.created" ? undefined : "released")
          : null;
        console.log("[connect-events] dispute_logged", tag, chargeId ?? "", disputeStatus ?? "", hold ? JSON.stringify(hold) : "");
        return {
          status: 200,
          body: {
            ok: true,
            outcome: "dispute_logged",
            dispute_status: disputeStatus,
            ...(hold ? { hold: hold.outcome ?? null, held_cents: hold.held_cents ?? 0 } : {}),
          },
        };
      }
      const disputed = typeof obj.amount === "number" ? obj.amount : null;
      if (!chargeId || disputed === null) {
        // Lost, with nothing to reverse by: the dispute is over, so is its hold.
        if (holdPi) await disputeHold(admin, disputeId as string, holdPi, "ended");
        console.log("[connect-events] dispute_shape", tag);
        return { status: 200, body: { ok: true, ignored: "dispute_shape" } };
      }
      // Stripe does not order events: the charge's amount_refunded is read
      // now, never the stored baseline. A read failure throws (500, retried).
      const charge = await deps.stripe("GET", `charges/${encodeURIComponent(chargeId)}`, undefined, { stripeAccount: event.account as string });
      const pi = paymentIntentOf(obj) ?? paymentIntentOf(charge);
      const row = pi ? await rowByPaymentIntent(admin, pi) : null;
      if (!row) {
        console.log("[connect-events] dispute_unmatched", tag, chargeId, pi ?? "");
        return ignored("dispute_unmatched");
      }
      const refunded = typeof charge.amount_refunded === "number" ? charge.amount_refunded : 0;
      const res = await refundGone(admin, row, pi as string, goneCents(charge, refunded, disputed), "dispute_lost");
      // MESITA-5578: the reversal first (it reads Available, which a hold
      // does not lower), then the hold ends: the held credit is never
      // spendable in between, and the guest never loses it twice.
      // MESITA-5644: a death between the two freezes nothing (the reversal
      // lowered what the hold covers) and Stripe's retry ends the hold.
      if (disputeId && row.kind === "purchase") await disputeHold(admin, disputeId, pi as string, "ended");
      // MESITA-5609: a lost dispute returns no application fee; the ledger
      // keeps what Stripe says it returned (an earlier refund's share, or 0).
      // MESITA-5839: read only after the hold has ended, so a failed fee read
      // never keeps the guest's credit held. It still answers 500; Stripe's
      // retry runs the reversal and the end of the hold again (both
      // replay-safe: no-ops the second time) and records the fee.
      const fee = await feeReturned(deps, row, pi as string, charge.application_fee);
      return {
        status: 200,
        body: {
          ok: true,
          [`${row.kind}_id`]: row.id,
          outcome: res.outcome ?? "applied",
          status: res.status ?? null,
          reason: "dispute_lost",
          ...(res.basket ? { basket: res.basket } : {}),
          ...fee,
        },
      };
    }

    case "payment_intent.amount_capturable_updated": {
      // MESITA-3856: the bank held a guest's card. No card pays a bill since
      // MESITA-4708 (and MESITA-5452 dropped the tab that held one), so the
      // hold is kept like any payment's and the settle reads it.
      const meta = (obj.metadata ?? {}) as Record<string, unknown>;
      const piId = typeof obj.id === "string" ? obj.id : null;
      if (meta.mesita_kind !== "wallet_payment" || !piId) return ignored("not_mesita");
      const row = await paymentForIntent(admin, meta, piId);
      if (!row) return ignored("unknown_payment");
      return { status: 200, body: { ok: true, payment_id: row.id, outcome: "held_keep" } };
    }

    case "payment_intent.succeeded":
    case "payment_intent.canceled":
    case "payment_intent.payment_failed": {
      // The place's own sales arrive on the same endpoint: only Mesita's
      // payments carry mesita_kind; anything else is acknowledged, never a
      // 500 (Stripe disables an endpoint that keeps failing).
      const meta = (obj.metadata ?? {}) as Record<string, unknown>;
      const piId = typeof obj.id === "string" ? obj.id : null;
      if (meta.mesita_kind === "wallet_voucher" && piId) return await voucherIntent(admin, deps.stripe, event, obj, meta, piId, tag);
      if (meta.mesita_kind !== "wallet_payment" || !piId) return ignored("not_mesita");
      const row = await paymentForIntent(admin, meta, piId);
      if (!row) {
        console.log("[connect-events] pi_unknown", tag, piId);
        return ignored("unknown_payment");
      }
      if (event.type === "payment_intent.payment_failed") {
        // A decline leaves the PI requires_payment_method: the guest may try
        // again; the cron cancels it after ten minutes and frees the credit.
        const err = (obj.last_payment_error ?? {}) as Record<string, unknown>;
        console.log("[connect-events] pi_failed", tag, row.id, String(err.code ?? err.decline_code ?? ""));
        return { status: 200, body: { ok: true, payment_id: row.id, outcome: "payment_failed_logged" } };
      }
      if (event.type === "payment_intent.succeeded") {
        // A card bill (MESITA-6653): the payment settles and the SQL pays its
        // bill (pay_bill_card_paid).
        const outcome = await settlePaidPayment(admin, row.id, piId);
        // MESITA-6656: Stripe's own fee on the bill's charge, by the one
        // writer, for Business › Payments' Bill row. Never throws.
        await recordStripeFee(billStripeFeeStore(admin), deps.stripe, { paymentIntent: piId, account: event.account as string });
        return { status: 200, body: { ok: true, payment_id: row.id, outcome } };
      }
      // Canceled: a Checkout's own PI is checkout.session.expired's to release.
      if (row.sessionId) return { status: 200, body: { ok: true, payment_id: row.id, ignored: "checkout_owns_it" } };
      await releasePayment(admin, row.id, "failed", "pi_canceled");
      return { status: 200, body: { ok: true, payment_id: row.id, outcome: "released" } };
    }

    case "account.updated": {
      // Stripe does not order delivery: an older event than the last one
      // applied is acknowledged and ignored. Two events in the same second
      // cannot be ordered by `created`, so on a tie the account is read from
      // Stripe now and that snapshot applied (as partnerEvent does).
      const created = event.created ?? 0;
      const tied = acct.last_event_created !== null && created === acct.last_event_created;
      if (acct.last_event_created !== null && created < acct.last_event_created) {
        console.log("[connect-events] account_stale", tag);
        return { status: 200, body: { ok: true, ignored: "stale_account_event" } };
      }
      const account = tied ? await deps.stripe("GET", `accounts/${event.account as string}`) : obj;
      // livemode is the key's universe, never the event's: the row keeps it.
      const { livemode: _mode, ...snapshot } = snapshotFromStripe(account, deps.livemode);
      const { error } = await updateAccountByStripeId(admin, event.account as string, { ...snapshot, last_event_created: created, updated_at: new Date().toISOString() });
      if (error) throw new Error(`account_update: ${error.message}`);
      // MESITA-4384: an account that can charge gets mesita.ai as an Apple
      // Pay / Google Pay domain. After the snapshot write and never blocking
      // it: a failure is logged and express-pay-setup repairs it later.
      if (snapshot.charges_enabled) {
        await registerAndStamp(admin, deps.stripe, {
          placeId: acct.place_id,
          accountId: event.account as string,
          livemode: deps.livemode,
        }).catch((err) => console.error("[connect-events] express_domains_failed", JSON.stringify({ place_id: acct.place_id, error: String(err).slice(0, 200) })));
      }
      return { status: 200, body: { ok: true, place_id: acct.place_id, outcome: "account_updated" } };
    }
  }
  return ignored("unhandled");
}

/** A voucher's PaymentIntent (MESITA-3552). A Checkout's own PI carries the
 *  same metadata: checkout.session.* owns those, so only a purchase with no
 *  session (bought with a saved card) is settled here. succeeded credits it
 *  (wallet_credit_purchase, replay-safe); canceled fails it; payment_failed
 *  is logged (the guest's own tap already released it, or the cron cancels
 *  it after ten minutes). A basket (MESITA-3841): the PI names the lead;
 *  every row (the lead and its followers) is credited or released. */
async function voucherIntent(
  admin: SupabaseClient,
  stripe: StripeCall,
  event: ConnectEvent,
  obj: Record<string, unknown>,
  meta: Record<string, unknown>,
  piId: string,
  tag: string,
): Promise<EventAnswer> {
  const store = purchaseStore(admin);
  let row = typeof meta.purchase_id === "string" && /^[0-9a-f-]{36}$/i.test(meta.purchase_id) ? await store.read(meta.purchase_id) : null;
  if (!row) {
    const byPi = await admin.from("wallet_purchases").select("id").eq("stripe_payment_intent_id", piId).is("basket_lead_id", null).maybeSingle();
    if (byPi.error) throw new Error(`purchases_read: ${byPi.error.message}`);
    if (byPi.data) row = await store.read((byPi.data as { id: string }).id);
  }
  if (!row) {
    console.log("[connect-events] voucher_pi_unknown", tag, piId);
    return ignored("unknown_purchase");
  }
  if (row.stripe_checkout_session_id) return { status: 200, body: { ok: true, purchase_id: row.id, ignored: "checkout_owns_it" } };
  if (event.type === "payment_intent.payment_failed") {
    const err = (obj.last_payment_error ?? {}) as Record<string, unknown>;
    console.log("[connect-events] voucher_pi_failed", tag, row.id, String(err.decline_code ?? err.code ?? ""));
    return { status: 200, body: { ok: true, purchase_id: row.id, outcome: "payment_failed_logged" } };
  }
  const followers = await store.followers(row.id);
  const basket = followers.length > 0 ? { basket: followers.length + 1 } : {};
  if (event.type === "payment_intent.succeeded") {
    // MESITA-5888: the fee check of every settle path, before the credit.
    await correctFeeMark(store, { leadId: row.id, piId, rows: [row, ...followers], pi: { ...obj, status: "succeeded" } });
    const outcome = await store.credit(
      row.id,
      piId,
      availableAtFromSession(obj, event.created, undefined, "paid"),
      availableAtFromSession(obj, event.created, undefined, "bonus"),
    );
    for (const f of followers) {
      await store.credit(
        f.id,
        piId,
        availableAtFromSession(obj, event.created, f.voucher, "paid"),
        availableAtFromSession(obj, event.created, f.voucher, "bonus"),
      );
    }
    // MESITA-4384: an express purchase's wallet, by the one writer.
    if (row.pay_source === "express") await recordPayWith(store, stripe, { leadId: row.id, account: event.account as string, pi: obj });
    // MESITA-5603: Stripe's own fee on the charge, by the one writer.
    await recordStripeFee(stripeFeeStore(admin), stripe, { paymentIntent: piId, account: event.account as string });
    return { status: 200, body: { ok: true, purchase_id: row.id, outcome, ...basket } };
  }
  await store.release(row.id, "pi_canceled");
  for (const f of followers) await store.release(f.id, "pi_canceled");
  return { status: 200, body: { ok: true, purchase_id: row.id, outcome: "released", ...basket } };
}

/** When one part of a voucher turns Available, from the charge, here the
 *  event's time (MESITA-5145: what was paid at once, the bonus 3 hours
 *  later). It reads the same rule as the read path (wallet.ts
 *  availableAtFor), so the two never disagree. */
function availableAtFromSession(session: Record<string, unknown>, createdSec: number | undefined, voucher: string | null | undefined, part: CreditPart): string | null {
  const meta = (session.metadata ?? {}) as Record<string, unknown>;
  const key = voucher !== undefined ? voucher : (typeof meta.voucher === "string" ? meta.voucher : null);
  const base = (createdSec ?? Math.floor(Date.now() / 1000)) * 1000;
  return availableAtFor(key, base, part);
}
