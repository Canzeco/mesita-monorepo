// Sending one payout to a person (MESITA-7129): one Refund, or one or more
// referral commissions, from the Stripe financial account that holds that
// money to the person's bank account. Only staff press Pay: nothing here runs
// by itself.
//
//   openPayout    a press of Pay. The row is written first (payout_open, SQL:
//                 one lock per person), then Stripe is asked to send it under
//                 an idempotency key made from the row's id. So a double tap,
//                 two admins at once, or a press after a lost answer all send
//                 one payout.
//   syncPayout    reads the payout from Stripe and stores what it says. Every
//                 event and every answer goes through it or the same rule, and
//                 nothing trusts an event's own content or its order.
//   cancelPayout  takes back a payout Stripe has not sent, so what it paid
//                 can be paid again.
//   payoutState   the plain state a screen shows.
//   payoutMoney   whether a kind of payout is open, and what its own Stripe
//                 account holds.
//
// The money. `currency` is the currency Mesita owes the person in (a Refund
// is in the place's, a commission in dollars). A Stripe financial account
// holds dollars, never pesos, so Stripe converts when they differ and the
// person is always paid pesos. Stripe never overdraws the account: a payout it
// has no money for is not sent and lands in needs_staff (insufficient_funds).
// Mesita checks the balance first as well, so staff read it before pressing
// sends anything.
//
// Paid means Stripe posted it. A bank can still send a posted payout back:
// the same payout then leaves posted, and posted_at with it.
//
// This is the payouts table's one writer after payout_open.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { flagOn } from "../core/flags.ts";
import { isStripeRefusal, StripeError, stripeErrorCode } from "../integrations/stripe/stripe.ts";
import type { StripeV2Call } from "../integrations/stripe/stripe-v2.ts";
import { PAYEE_CURRENCY, type PayeeRow, type PayoutDeps, readPayee, refreshPayee } from "./payee.ts";

export type PayoutKind = "refund" | "referral";
export type PayoutStatus = "sending" | "posted" | "needs_bank" | "needs_staff" | "canceled";

export type PayoutRow = {
  id: string;
  request_id: string;
  payee_id: string;
  livemode: boolean;
  kind: PayoutKind;
  /** The ids of the Refund or the commissions it pays. */
  pays: string[];
  amount_cents: number;
  currency: string;
  financial_account: string;
  stripe_payout_method_id: string;
  stripe_payout_id: string | null;
  status: PayoutStatus;
  failure_code: string | null;
  failure_detail: string | null;
  pressed_by: string;
  version: number;
  created_at: string;
  posted_at: string | null;
  returned_at: string | null;
};

export const PAYOUT_COLUMNS =
  "id, request_id, payee_id, livemode, kind, pays, amount_cents, currency, financial_account, stripe_payout_method_id, stripe_payout_id, status, failure_code, failure_detail, pressed_by, version, created_at, posted_at, returned_at";

/** The currency both financial accounts pay from. */
const SOURCE_CURRENCY = "usd";

/** Stripe forgets an idempotency key after 30 days. Past this, a payout whose
 *  answer was lost is never sent again: a person looks in Stripe. */
const KEY_WINDOW_MS = 29 * 24 * 60 * 60 * 1000;

/** How long a payout may wait for Stripe's answer before it reads as not
 *  confirmed: past an Edge Function's longest run (400 s). */
const ANSWER_LATE_MS = 10 * 60 * 1000;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});

// ── Results ────────────────────────────────────────────────────────────────

/** Why a press of Pay did not send:
 *    not_available     the flag is off
 *    stripe_off        the payouts key is not set
 *    not_set_up        the financial account for this kind is not set, or closed
 *    needs_bank        Stripe cannot pay this person: they add or fix their bank account
 *    bank_changed      their bank account changed too recently; `payable_at` says when
 *    not_enough_money  the financial account does not hold enough
 *    already_paid      what it pays was paid by `payout`
 *    needs_staff       Stripe did not send it, for a reason only Mesita can fix (payout.failure_code)
 *    canceled          this press was canceled; a new press needs a new request_id
 *    request_reused    this request_id opened a different payout
 *    stripe            Stripe failed or did not answer. With a `payout`, it may have been sent: press again, it never sends twice
 *    check_stripe      Stripe's answer was lost over 29 days ago: a person looks in Stripe first */
export type PayoutRefusal =
  | "not_available"
  | "stripe_off"
  | "not_set_up"
  | "needs_bank"
  | "bank_changed"
  | "not_enough_money"
  | "already_paid"
  | "needs_staff"
  | "canceled"
  | "request_reused"
  | "stripe"
  | "check_stripe";

/** `joined`: an earlier press had already opened this payout. */
export type PayoutResult =
  | { ok: true; payout: PayoutRow; joined: boolean }
  // An opener of a later step may refuse with a code of its own.
  // `amount_cents`: with `changed`, what it is now.
  | { ok: false; code: PayoutRefusal | (string & Record<never, never>); payout?: PayoutRow; payable_at?: string; amount_cents?: number };

const refuse = (code: PayoutRefusal, payout?: PayoutRow): PayoutResult => ({ ok: false, code, ...(payout ? { payout } : {}) });

/** A payout as the answer to a press. */
function answer(payout: PayoutRow, joined: boolean): PayoutResult {
  switch (payout.status) {
    case "posted":
      return joined ? refuse("already_paid", payout) : { ok: true, payout, joined };
    case "sending":
      return { ok: true, payout, joined };
    default:
      return refuse(payout.status, payout);
  }
}

// ── The plain state ────────────────────────────────────────────────────────

/** Where a person's money stands, in the words the screens use. Pure.
 *    needs_bank  they add a bank account, or fix the one that failed
 *    ready       Mesita can press Pay
 *    on_its_way  with Stripe
 *    paid        Stripe posted it
 *    problem     Mesita fixes it: `reason` is the code (not_confirmed: Stripe
 *                never answered, so staff press Pay again, which never sends
 *                twice; check_stripe: past 29 days a person looks in Stripe) */
export type PayoutState = { state: "needs_bank" | "ready" | "on_its_way" | "paid" | "problem"; reason: string | null };

/** `payout` is the last one opened for the thing being shown, or null. */
export function payoutState(
  payee: Pick<PayeeRow, "ready" | "stripe_payout_method_id"> | null,
  payout: Pick<PayoutRow, "status" | "failure_code" | "stripe_payout_id" | "stripe_payout_method_id" | "created_at"> | null,
  nowMs: number = Date.now(),
): PayoutState {
  if (payout?.status === "posted") return { state: "paid", reason: null };
  if (payout?.status === "needs_staff") return { state: "problem", reason: payout.failure_code };
  if (payout?.status === "sending") {
    const age = nowMs - Date.parse(payout.created_at);
    if (payout.stripe_payout_id || (!payout.failure_code && age <= ANSWER_LATE_MS)) return { state: "on_its_way", reason: null };
    return { state: "problem", reason: age > KEY_WINDOW_MS ? "check_stripe" : "not_confirmed" };
  }
  // The bank account that failed is still the one in use.
  if (payout?.status === "needs_bank" && (!payee?.ready || payee.stripe_payout_method_id === payout.stripe_payout_method_id)) {
    return { state: "needs_bank", reason: payout.failure_code };
  }
  return { state: payee?.ready ? "ready" : "needs_bank", reason: null };
}

// ── Reads and the one write ────────────────────────────────────────────────

/** A payout by Mesita's id, or null. Throws on a failed read. */
export async function readPayout(admin: SupabaseClient, id: string): Promise<PayoutRow | null> {
  const { data, error } = await admin.from("payouts").select(PAYOUT_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`payouts: ${error.message}`);
  return (data as PayoutRow | null) ?? null;
}

/** A payout by Stripe's id, or null. Throws on a failed read. */
export async function readPayoutByStripeId(admin: SupabaseClient, stripeId: string): Promise<PayoutRow | null> {
  const { data, error } = await admin.from("payouts").select(PAYOUT_COLUMNS).eq("stripe_payout_id", stripeId).maybeSingle();
  if (error) throw new Error(`payouts: ${error.message}`);
  return (data as PayoutRow | null) ?? null;
}

type Patch = Partial<Pick<PayoutRow, "stripe_payout_id" | "status" | "failure_code" | "failure_detail" | "posted_at" | "returned_at">>;

/** Writes only over the row as it was read: null when someone wrote first.
 *  Every write counts up, even one that changes nothing, so an older answer
 *  from Stripe can never land over a newer one. */
async function write(admin: SupabaseClient, row: PayoutRow, patch: Patch): Promise<PayoutRow | null> {
  const { data, error } = await admin
    .from("payouts")
    .update({ ...patch, version: row.version + 1, updated_at: new Date().toISOString() })
    .eq("id", row.id)
    .eq("version", row.version)
    .select(PAYOUT_COLUMNS);
  if (error) throw new Error(`payouts update: ${error.message}`);
  return Array.isArray(data) ? ((data[0] as PayoutRow | undefined) ?? null) : null;
}

// ── What Stripe says ───────────────────────────────────────────────────────

/** Who fixes a failed payout: the person, when the reason is their bank
 *  account or their details; Mesita for everything else. Stripe names the
 *  first kind payout_method_*. Pure. */
export function whoFixes(code: string): "needs_bank" | "needs_staff" {
  if (code === "payout_method_usage_frequency_limit_exceeded") return "needs_staff";
  const person = ["account_not_configured_as_recipient", "recipient_capability_not_active", "default_payout_method_config_not_found", "invalid_payout_method_country"];
  return code.startsWith("payout_method_") || person.includes(code) ? "needs_bank" : "needs_staff";
}

/** The row's next values from Stripe's PayoutIntent as it is now. Throws when
 *  the intent is not this payout, or its status is one Mesita does not know. */
export function patchFrom(row: PayoutRow, intent: Json, nowIso: string): Patch {
  if (intent.livemode !== row.livemode) throw new Error(`payout ${row.id}: Stripe's payout is of the other mode`);
  const named = obj(intent.metadata).mesita_payout_id;
  if (named !== undefined && named !== row.id) throw new Error(`payout ${row.id}: ${intent.id} is another payout`);
  const base: Patch = { stripe_payout_id: String(intent.id), failure_code: null, failure_detail: null, posted_at: null, returned_at: row.returned_at };
  const posted = obj(intent.status_transitions).posted_at;
  switch (intent.status) {
    case "pending":
    case "processing":
      return { ...base, status: "sending" };
    case "posted":
      return { ...base, status: "posted", posted_at: typeof posted === "string" ? posted : nowIso, returned_at: null };
    case "canceled":
      return { ...base, status: "canceled" };
    case "requires_action": {
      const next = obj(intent.next_action);
      const failed = next.type === "handle_failure" ? obj(next.handle_failure).failure_reason : "confirmation_required";
      const code = (typeof failed === "string" && failed ? failed : "unknown_failure").slice(0, 64);
      const cameBack = row.status === "posted" || typeof posted === "string";
      return { ...base, status: whoFixes(code), failure_code: code, returned_at: row.returned_at ?? (cameBack ? nowIso : null) };
    }
    default:
      throw new Error(`payout ${row.id}: Stripe says ${String(intent.status)}`);
  }
}

/** Reads a payout from Stripe and stores what it says now. `stripeId` names
 *  the intent when the row does not have it yet. Read row, read Stripe, write
 *  over that row only: when another writer got in between, all three again. A
 *  payout Stripe was never heard to make is answered as it is. Throws on a
 *  failed read, write or Stripe call. */
export async function syncPayout(deps: PayoutDeps, payoutId: string, stripeId?: string): Promise<PayoutRow> {
  if (!deps.stripe) throw new Error("payouts: no Stripe key");
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await readPayout(deps.admin, payoutId);
    if (!row) throw new Error(`payout ${payoutId}: no such row`);
    if (row.livemode !== deps.livemode) throw new Error(`payout ${payoutId}: of the other Stripe mode`);
    const id = row.stripe_payout_id ?? stripeId;
    if (!id) return row;
    const intent = await deps.stripe("GET", `money_management/payout_intents/${id}`);
    const written = await write(deps.admin, row, patchFrom(row, intent, new Date().toISOString()));
    if (written) return written;
  }
  throw new Error(`payout ${payoutId}: could not be stored, others kept writing`);
}

/** Stores an intent Stripe just answered; when someone wrote the row first,
 *  reads both again. */
async function store(deps: PayoutDeps, row: PayoutRow, intent: Json): Promise<PayoutRow> {
  return (await write(deps.admin, row, patchFrom(row, intent, new Date().toISOString()))) ?? (await syncPayout(deps, row.id, String(intent.id)));
}

// ── Pay ────────────────────────────────────────────────────────────────────

/** The body of Stripe's payout. Made only of the row, so the same payout is
 *  always the same request. Pure. */
export function payoutParams(row: PayoutRow, recipientId: string): Json {
  return {
    from: { financial_account: row.financial_account, currency: SOURCE_CURRENCY },
    to: { recipient: recipientId, payout_method: row.stripe_payout_method_id, currency: PAYEE_CURRENCY },
    amount: { value: row.amount_cents, currency: row.currency },
    description: row.kind === "refund" ? "Mesita refund" : "Mesita referral commission",
    metadata: { mesita_payout_id: row.id },
  };
}

/** Asks Stripe to send a payout it has not confirmed yet. The key is the
 *  payout's id, so asking again answers the first request, never a second
 *  payout. */
async function send(deps: PayoutDeps, stripe: StripeV2Call, recipientId: string, row: PayoutRow, joined: boolean): Promise<PayoutResult> {
  if (Date.now() - Date.parse(row.created_at) > KEY_WINDOW_MS) return refuse("check_stripe", row);
  let intent: Json;
  try {
    intent = await stripe("POST", "money_management/payout_intents", payoutParams(row, recipientId), { idempotencyKey: `payout:${row.id}` });
  } catch (err) {
    console.error(`[payouts] send ${row.id}: ${errorMessage(err)}`);
    // The other press is sending it right now.
    if (err instanceof StripeError && err.httpStatus === 409) return answer((await readPayout(deps.admin, row.id)) ?? row, true);
    const code = stripeErrorCode(err);
    // Stripe's own no: nothing was made. A key or rate refusal says nothing
    // about an earlier press whose answer was lost, so it is not one.
    const refused = isStripeRefusal(err) && ![401, 403, 429].includes(err.httpStatus);
    const patch: Patch = { failure_code: code, failure_detail: errorMessage(err).slice(0, 500), ...(refused ? { status: whoFixes(code) } : {}) };
    const after = (await write(deps.admin, row, patch)) ?? (await readPayout(deps.admin, row.id)) ?? row;
    return after.status === "sending" && !after.stripe_payout_id ? refuse("stripe", after) : answer(after, joined);
  }
  return answer(await store(deps, row, intent), joined);
}

/** The payout, not canceled, that already pays one of these, newest first. */
async function standingPayout(admin: SupabaseClient, payeeId: string, kind: PayoutKind, pays: string[]): Promise<PayoutRow | null> {
  const { data, error } = await admin
    .from("payouts")
    .select(PAYOUT_COLUMNS)
    .eq("payee_id", payeeId)
    .eq("kind", kind)
    .in("status", ["sending", "posted", "needs_bank", "needs_staff"])
    .order("created_at", { ascending: false });
  if (error) throw new Error(`payouts: ${error.message}`);
  return ((data ?? []) as PayoutRow[]).find((p) => p.pays.some((id) => pays.includes(id))) ?? null;
}

/** The financial account a kind of payout leaves from, or null. */
async function financialAccount(admin: SupabaseClient, kind: PayoutKind, livemode: boolean): Promise<string | null> {
  const { data, error } = await admin.from("payout_config").select("refund_account, referral_account").eq("livemode", livemode).maybeSingle();
  if (error) throw new Error(`payout_config: ${error.message}`);
  const row = data as { refund_account: string | null; referral_account: string | null } | null;
  return (kind === "refund" ? row?.refund_account : row?.referral_account) ?? null;
}

/** What a financial account can send now, in its own currency. Null: it is not
 *  this mode's, or it is closed. Throws on a failed Stripe call. */
async function availableCents(stripe: StripeV2Call, account: string, livemode: boolean): Promise<number | null> {
  const fa = await stripe("GET", `money_management/financial_accounts/${account}`);
  if (fa.livemode !== livemode || fa.status !== "open") return null;
  return Number(obj(obj(obj(fa.balance).available)[SOURCE_CURRENCY]).value ?? 0);
}

/** Whether a kind of payout can be paid at all, and the money its own account
 *  holds. `available_usd_cents` is null when Stripe did not answer: the amount
 *  is unknown, never zero. Throws when the database cannot be read. */
export type PayoutMoney =
  | { open: true; available_usd_cents: number | null }
  | { open: false; why: "not_available" | "stripe_off" | "not_set_up" };
export async function payoutMoney(deps: PayoutDeps, kind: PayoutKind): Promise<PayoutMoney> {
  if (!(await flagOn(deps.admin, "global_payouts"))) return { open: false, why: "not_available" };
  if (!deps.stripe) return { open: false, why: "stripe_off" };
  const account = await financialAccount(deps.admin, kind, deps.livemode);
  if (!account) return { open: false, why: "not_set_up" };
  try {
    const cents = await availableCents(deps.stripe, account, deps.livemode);
    return cents === null ? { open: false, why: "not_set_up" } : { open: true, available_usd_cents: cents };
  } catch (err) {
    console.error(`[payouts] balance of ${kind}: ${errorMessage(err)}`);
    return { open: true, available_usd_cents: null };
  }
}

/** Whether the financial account can pay this. In its own currency the amounts
 *  are compared; in another one Stripe converts, so it only has to hold
 *  something, and Stripe refuses what it cannot cover. */
async function checkMoney(stripe: StripeV2Call, account: string, livemode: boolean, amount: number, currency: string): Promise<"ok" | "not_set_up" | "not_enough_money"> {
  const available = await availableCents(stripe, account, livemode);
  if (available === null) return "not_set_up";
  return available >= (currency === SOURCE_CURRENCY ? amount : 1) ? "ok" : "not_enough_money";
}

export type PayoutRequest = {
  /** One press of Pay: the same id again answers the same payout. */
  request_id: string;
  /** The guest being paid. */
  consumer_id: string;
  kind: PayoutKind;
  /** What it pays: one Refund's id, or the ids of this person's commissions. */
  pays: string[];
  amount_cents: number;
  /** The currency Mesita owes it in, lowercase. */
  currency: string;
  /** The admin's account id. */
  pressed_by: string;
  /** The SQL function that opens the row. Default payout_open. A step that
   *  keeps its own rows names its own function, with payout_open's arguments
   *  and answer: it checks them, calls payout_open and stores the payout's id
   *  on them, in one transaction. */
  opener?: string;
};

/** One press of Pay. Anything that already pays the same thing is answered or
 *  finished, never doubled; one that failed is canceled at Stripe first, then
 *  opened again. The door checks that a super admin pressed it, and takes the
 *  amount from its own rows, never from the screen. Throws when the database
 *  cannot be read or written. */
export async function openPayout(deps: PayoutDeps, req: PayoutRequest): Promise<PayoutResult> {
  const { admin, stripe, livemode } = deps;
  if (!(await flagOn(admin, "global_payouts"))) return refuse("not_available");
  if (!stripe) return refuse("stripe_off");
  const payee = await readPayee(admin, req.consumer_id, livemode);
  const recipient = payee?.stripe_recipient_id;
  if (!payee || !recipient) return refuse("needs_bank");

  try {
    const standing = await standingPayout(admin, payee.id, req.kind, req.pays);
    if (standing) {
      const failed = standing.status === "needs_bank" || standing.status === "needs_staff";
      if (!failed || standing.request_id === req.request_id) return await finish(deps, stripe, recipient, standing);
      const after = await cancelRow(deps, stripe, standing);
      if (after.status !== "canceled") return answer(after, true);
    }

    const account = await financialAccount(admin, req.kind, livemode);
    if (!account) return refuse("not_set_up");
    if (!(await refreshPayee(deps, payee)).payee.ready) return refuse("needs_bank");
    const money = await checkMoney(stripe, account, livemode, req.amount_cents, req.currency);
    if (money !== "ok") return refuse(money);
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    console.error(`[payouts] open for ${payee.id}: ${errorMessage(err)}`);
    return refuse("stripe");
  }

  const { data, error } = await admin.rpc(req.opener ?? "payout_open", {
    p_request_id: req.request_id,
    p_consumer_id: req.consumer_id,
    p_livemode: livemode,
    p_kind: req.kind,
    p_pays: req.pays,
    p_amount_cents: req.amount_cents,
    p_currency: req.currency,
    p_pressed_by: req.pressed_by,
  });
  if (error) throw new Error(`${req.opener ?? "payout_open"}: ${error.message}`);
  const opened = data as { result?: "opened" | "joined" | "taken"; payout?: PayoutRow; code?: string; payable_at?: string };
  if (!opened.payout) return { ok: false, code: opened.code ?? "needs_staff", ...(opened.payable_at ? { payable_at: opened.payable_at } : {}) };
  if (opened.result !== "opened") return await finish(deps, stripe, recipient, opened.payout);
  return await send(deps, stripe, recipient, opened.payout, false);
}

/** A payout an earlier press opened: sent now if Stripe never confirmed it. */
async function finish(deps: PayoutDeps, stripe: StripeV2Call, recipientId: string, row: PayoutRow): Promise<PayoutResult> {
  return row.status === "sending" && !row.stripe_payout_id ? await send(deps, stripe, recipientId, row, true) : answer(row, true);
}

// ── Taking one back ────────────────────────────────────────────────────────

/** Cancels at Stripe, or here alone when Stripe refused to make it. Stripe's
 *  no (it posted, or is already canceled) is answered by reading it again. */
async function cancelRow(deps: PayoutDeps, stripe: StripeV2Call, row: PayoutRow): Promise<PayoutRow> {
  if (row.status === "canceled" || row.status === "posted") return row;
  if (!row.stripe_payout_id) {
    // Still sending: Stripe may have made it, so it is not Mesita's to drop.
    if (row.status === "sending") return row;
    return (await write(deps.admin, row, { status: "canceled" })) ?? (await readPayout(deps.admin, row.id)) ?? row;
  }
  let intent: Json;
  try {
    intent = await stripe("POST", `money_management/payout_intents/${row.stripe_payout_id}/cancel`);
  } catch (err) {
    if (!isStripeRefusal(err)) throw err;
    return await syncPayout(deps, row.id);
  }
  return await store(deps, row, intent);
}

/** Takes back a payout Stripe has not sent. `ok` only when it is canceled;
 *  otherwise the payout as it stands, with its code (a sent one: already_paid;
 *  one still on its way: stripe). Throws when the database cannot be read or
 *  written. */
export async function cancelPayout(deps: PayoutDeps, payoutId: string): Promise<PayoutResult> {
  if (!(await flagOn(deps.admin, "global_payouts"))) return refuse("not_available");
  if (!deps.stripe) return refuse("stripe_off");
  const row = await readPayout(deps.admin, payoutId);
  if (!row || row.livemode !== deps.livemode) throw new Error(`payout ${payoutId}: no such row in this mode`);
  let after: PayoutRow;
  try {
    after = await cancelRow(deps, deps.stripe, row);
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    console.error(`[payouts] cancel ${payoutId}: ${errorMessage(err)}`);
    return refuse("stripe", row);
  }
  if (after.status === "canceled") return { ok: true, payout: after, joined: false };
  return refuse(after.status === "sending" ? "stripe" : after.status === "posted" ? "already_paid" : after.status, after);
}
