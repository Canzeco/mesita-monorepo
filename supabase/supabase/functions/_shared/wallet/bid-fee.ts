// MESITA-6648, MESITA-6725: every Mesita fee a place owes, charged to the
// place's card once a month (Pato, 2026-12-10 "Monthly charge"; 2026-12-11 on
// MESITA-6699: one system for every country). 10% of a bid, 5% of a voucher,
// 5% of the card part of a bill paid by card through Mesita; a bill paid with
// credit or at the table owes nothing. No guest charge carries an
// application fee (money_config.collect_fee stays off), so each row stores
// its fee as owed (`fee_collected = invoice`) and this module collects it on
// Mesita's own Stripe account. The names keep "bid": the charge began as the
// bid fee's.
//
//   - The statement (SQL place_bid_fee_statement_open): every bid, voucher
//     and card bill row paid before the 1st of this month in Mexico City
//     that no charge has stated yet (vouchers and bills only when opened
//     since MESITA_FEE_SINCE), in the place's currency. Under Stripe's
//     minimum (MX$10; 50 hundredths elsewhere) it waits and carries forward.
//     One unpaid per place.
//   - The charge: one off-session PaymentIntent against the card the owner
//     added (place_fee_cards), created unconfirmed under a key per charge
//     and attempt, named on the row, then confirmed (MESITA-6666: never two
//     charges for one statement; see chargeStatement).
//   - Unpaid (failed, or no card): wallet_bid_open refuses the place and the
//     place screen hides Bid Credits, until a charge succeeds. Vouchers and
//     bills never pause. Adding a card retries a failed or no_card charge at
//     once (business-fee-card-sync); the cron retries daily.
//
// Behind the `bid_fee_charge` flag: off, the cron states and charges nothing
// and the Payments page shows no Mesita fee row. Docs:
// docs/pricing/bid-fee-charge.md.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { inFlight } from "./voucher-card.ts";
import { toStripeAmount } from "./money.ts";

/** Stripe's smallest MXN charge is MX$10.00; less waits for next month. A
 *  place in another currency waits under 50 of its hundredths (in SQL). */
export const BID_FEE_MIN_CENTS = 10_00;

export type BidFeeCharge = {
  id: string;
  place_id: string;
  livemode: boolean;
  currency: string;
  amount_cents: number;
  status: "pending" | "paid" | "failed" | "no_card";
  attempts: number;
  stripe_payment_intent_id: string | null;
  last_error: string | null;
};

export type FeeCard = { stripe_customer: string; payment_method: string | null };

/** 00:00 on the 1st of `now`'s month in Mexico City (UTC−6 all year since
 *  2022, no DST), as a UTC instant: a statement holds rows paid before it. */
export function cutBefore(now: Date): Date {
  const local = new Date(now.getTime() - 6 * 3600_000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1, 6, 0, 0));
}

/** One key per charge and attempt: a retry after a decline is a new
 *  PaymentIntent; any retry of the same attempt (a lost answer, a 5xx, a
 *  killed run) is the same one. */
export function chargeKey(chargeId: string, attempt: number): string {
  return `bid-fee:${chargeId}:${attempt}`;
}

/** The confirm's own key: a confirm replayed answers its first result. */
export function confirmKey(chargeId: string, attempt: number): string {
  return `bid-fee-confirm:${chargeId}:${attempt}`;
}

/** A PaymentIntent's status as the charge's next status. `processing`,
 *  `requires_confirmation` (created, never confirmed: the run confirms it)
 *  and an unknown status stay pending. */
export function statusOfIntent(pi: Record<string, unknown>): "paid" | "failed" | "pending" {
  const s = String(pi.status ?? "");
  if (s === "succeeded") return "paid";
  if (s === "requires_payment_method" || s === "requires_action" || s === "canceled") return "failed";
  return "pending";
}

export type BidFeeDeps = {
  admin: SupabaseClient;
  stripe: StripeCall | null;
  livemode: boolean;
  now: () => Date;
};

async function readCard(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<FeeCard | null> {
  const { data, error } = await admin
    .from("place_fee_cards")
    .select("stripe_customer, payment_method")
    .eq("place_id", placeId)
    .eq("livemode", livemode)
    .maybeSingle();
  if (error) throw new Error(`place_fee_cards: ${error.message}`);
  return (data as FeeCard | null) ?? null;
}

/** What a write expects the row to hold; a row that moved is left alone. */
type Guard = { status: BidFeeCharge["status"][]; attempts?: number; pi?: string | null };

/** THE LOCK: an update that lands only on the row as the caller read it, so
 *  the cron and a card sync racing on one charge cannot both start the same
 *  attempt, name two PaymentIntents, or undo each other. True when it landed. */
async function writeCharge(admin: SupabaseClient, id: string, guard: Guard, patch: Record<string, unknown>): Promise<boolean> {
  let q = admin.from("place_bid_fee_charges").update(patch).eq("id", id).in("status", guard.status);
  if (guard.attempts !== undefined) q = q.eq("attempts", guard.attempts);
  if (guard.pi !== undefined) q = guard.pi === null ? q.is("stripe_payment_intent_id", null) : q.eq("stripe_payment_intent_id", guard.pi);
  const { data, error } = await q.select("id");
  if (error) throw new Error(`place_bid_fee_charges: ${error.message}`);
  return ((data ?? []) as unknown[]).length > 0;
}

/** The place's unpaid charge, cut now when its unstated rows reach the
 *  minimum; null when nothing is owed yet. */
export async function openStatement(deps: BidFeeDeps, placeId: string): Promise<BidFeeCharge | null> {
  const { data, error } = await deps.admin.rpc("place_bid_fee_statement_open", {
    p_place_id: placeId,
    p_livemode: deps.livemode,
    p_before: cutBefore(deps.now()).toISOString(),
    p_min_cents: BID_FEE_MIN_CENTS,
  });
  if (error) throw new Error(`place_bid_fee_statement_open: ${error.message}`);
  const charge = (data as { charge?: BidFeeCharge | null } | null)?.charge ?? null;
  return charge;
}

/** Every PaymentIntent Stripe holds for this charge (any attempt), by its
 *  metadata. Search lags writes by up to a minute; the daily cron is far
 *  behind any attempt it looks for. */
async function intentsOf(stripe: StripeCall, chargeId: string): Promise<Record<string, unknown>[]> {
  const res = await stripe("GET", "payment_intents/search", { query: `metadata['bid_fee_charge_id']:'${chargeId}'`, limit: 20 });
  return (res.data ?? []) as Record<string, unknown>[];
}

/** The one PaymentIntent of attempt N to carry on with: a succeeded one
 *  first, then one still moving (processing, never confirmed). None when
 *  every one is over (declined, canceled) or Stripe has none. */
function liveIntent(found: Record<string, unknown>[], attempt: number): Record<string, unknown> | null {
  const mine = found.filter((pi) => {
    const m = (pi.metadata ?? {}) as Record<string, unknown>;
    return m.attempt === undefined || String(m.attempt) === String(attempt);
  });
  const paid = found.find((pi) => pi.status === "succeeded");
  if (paid) return paid;
  return mine.find((pi) => pi.status === "processing") ?? mine.find((pi) => pi.status === "requires_confirmation") ?? null;
}

/** Charges one unpaid statement at most once (MESITA-6666):
 *
 *   1. a row that names a PaymentIntent is read back (and confirmed, if it
 *      never was), never charged again;
 *   2. a pending row with attempts > 0 and no PaymentIntent first asks Stripe
 *      by metadata whether attempt N made one; if not, attempt N runs again
 *      under its own key N, never a new key;
 *   3. otherwise (a new charge, a decline, no card) attempt N+1 starts with a
 *      guarded write: the loser of a race with a twin run touches nothing;
 *   4. the PaymentIntent is created UNCONFIRMED under the attempt's key,
 *      named on the row (guarded), and only then confirmed. A PaymentIntent
 *      the row does not name is never confirmed by anyone.
 *
 *  No card → no_card; a decline → failed; success → paid; anything still
 *  moving (processing, Stripe down, a lost answer) → pending, read next run. */
export async function chargeStatement(deps: BidFeeDeps, charge: BidFeeCharge): Promise<BidFeeCharge["status"]> {
  const { admin, stripe } = deps;
  const now = deps.now().toISOString();
  if (charge.status === "paid") return "paid";
  if (!stripe) throw new Error("stripe_off");

  const pending = { status: ["pending"] as BidFeeCharge["status"][] };

  /** Where a named PaymentIntent stands, as the charge's status. */
  const step = async (attempt: number, pi: Record<string, unknown>, mayConfirm: boolean): Promise<BidFeeCharge["status"]> => {
    const piId = String(pi.id);
    if (pi.status === "requires_confirmation") return mayConfirm ? await confirm(attempt, piId) : "pending";
    const next = statusOfIntent(pi);
    if (next === "paid") {
      await writeCharge(admin, charge.id, { ...pending, pi: piId }, { status: "paid", paid_at: now, last_error: null });
    }
    if (next === "failed") {
      await writeCharge(admin, charge.id, { ...pending, pi: piId }, { status: "failed", last_error: lastError(pi) });
    }
    return next;
  };

  /** Confirms the named PaymentIntent under the attempt's one confirm key. A
   *  card_error is stepped on the PaymentIntent's real status, read again. */
  const confirm = async (attempt: number, piId: string): Promise<BidFeeCharge["status"]> => {
    let pi: Record<string, unknown>;
    try {
      pi = await stripe("POST", `payment_intents/${encodeURIComponent(piId)}/confirm`, { off_session: true }, {
        idempotencyKey: confirmKey(charge.id, attempt),
      });
    } catch (err) {
      if (inFlight(err)) return "pending";
      if (err instanceof StripeError && (err.type === "card_error" || err.httpStatus === 402)) {
        const after = await stripe("GET", `payment_intents/${encodeURIComponent(piId)}`);
        return await step(attempt, after, false);
      }
      // Stripe down or the answer lost: the row names the PaymentIntent, so
      // the next run reads it and never charges again.
      throw err;
    }
    return await step(attempt, pi, false);
  };

  // 1. A pending row that names its PaymentIntent: read it.
  if (charge.status === "pending" && charge.stripe_payment_intent_id) {
    const pi = await stripe("GET", `payment_intents/${encodeURIComponent(charge.stripe_payment_intent_id)}`);
    return await step(charge.attempts, pi, true);
  }

  let attempt = charge.attempts;
  const resume = charge.status === "pending" && attempt > 0;
  if (resume) {
    // 2. Attempt N started and its PaymentIntent was never named: ask Stripe.
    const found = liveIntent(await intentsOf(stripe, charge.id), attempt);
    if (found) {
      const piId = String(found.id);
      if (!(await writeCharge(admin, charge.id, { ...pending, attempts: attempt, pi: null }, { stripe_payment_intent_id: piId, tried_at: now }))) {
        return "pending";
      }
      return await step(attempt, found, true);
    }
  }

  const card = await readCard(admin, charge.place_id, charge.livemode);
  if (!card?.payment_method) {
    await writeCharge(admin, charge.id, { status: [charge.status], attempts: attempt, pi: charge.stripe_payment_intent_id }, {
      status: "no_card",
      stripe_payment_intent_id: null,
      tried_at: now,
      last_error: "no_card",
    });
    return "no_card";
  }

  if (!resume) {
    // 3. A new attempt, taken by exactly one run.
    const took = await writeCharge(admin, charge.id, { status: [charge.status], attempts: attempt, pi: charge.stripe_payment_intent_id }, {
      status: "pending",
      attempts: attempt + 1,
      stripe_payment_intent_id: null,
      tried_at: now,
    });
    if (!took) return "pending";
    attempt += 1;
  }

  // 4. Create unconfirmed, name it, then confirm.
  let pi: Record<string, unknown>;
  try {
    pi = await stripe("POST", "payment_intents", {
      amount: toStripeAmount(charge.amount_cents, charge.currency),
      currency: charge.currency,
      customer: card.stripe_customer,
      payment_method: card.payment_method,
      payment_method_types: ["card"],
      description: "Mesita fee",
      metadata: { place_id: charge.place_id, bid_fee_charge_id: charge.id, attempt: String(attempt), kind: "bid_fee" },
    }, { idempotencyKey: chargeKey(charge.id, attempt) });
  } catch (err) {
    // A twin holds the key, or key N already made a PaymentIntent with other
    // terms (a new card) that search has not shown yet: the next run finds it.
    if (inFlight(err)) return "pending";
    throw err;
  }
  const piId = String(pi.id ?? "");
  if (!piId) throw new Error("payment_intent_create: no id");
  if (!(await writeCharge(admin, charge.id, { ...pending, attempts: attempt, pi: null }, { stripe_payment_intent_id: piId }))) {
    // The row moved (a twin named its own) or names this one already.
    return "pending";
  }
  return await step(attempt, pi, true);
}

function lastError(pi: Record<string, unknown>): string {
  const e = pi.last_payment_error as { code?: unknown; decline_code?: unknown; message?: unknown } | undefined;
  return String(e?.decline_code ?? e?.code ?? e?.message ?? pi.status ?? "failed");
}

export type BidFeeRunReport = { places: number; cut: number; paid: number; failed: number; no_card: number; errors: string[] };

/** The daily run: every place with unstated bid rows from before this month,
 *  or an unpaid charge, gets its statement and one charge attempt. */
export async function runBidFeeCharges(deps: BidFeeDeps): Promise<BidFeeRunReport> {
  const report: BidFeeRunReport = { places: 0, cut: 0, paid: 0, failed: 0, no_card: 0, errors: [] };
  const { data, error } = await deps.admin.rpc("place_bid_fee_due", {
    p_livemode: deps.livemode,
    p_before: cutBefore(deps.now()).toISOString(),
  });
  if (error) {
    report.errors.push(`place_bid_fee_due: ${error.message}`);
    return report;
  }
  const places = ((data ?? []) as unknown[]).map((r) => typeof r === "string" ? r : String((r as Record<string, unknown>).place_bid_fee_due ?? ""))
    .filter(Boolean);
  report.places = places.length;
  for (const placeId of places) {
    try {
      const charge = await openStatement(deps, placeId);
      if (!charge) continue;
      if (charge.attempts === 0 && charge.status === "pending" && !charge.stripe_payment_intent_id) report.cut++;
      const next = await chargeStatement(deps, charge);
      if (next === "paid") report.paid++;
      if (next === "failed") report.failed++;
      if (next === "no_card") report.no_card++;
    } catch (err) {
      report.errors.push(`${placeId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return report;
}

/** After the owner is back from the card page (saved or cancelled): a failed
 *  or no_card charge is tried again at once, so a paused place takes bids as
 *  soon as it pays. A pending charge is the cron's (it may be processing at
 *  Stripe): it is never touched here. The new attempt is taken by the guarded
 *  attempts write, so a card sync racing the cron starts it at most once. */
export async function retryAfterCard(deps: BidFeeDeps, placeId: string): Promise<BidFeeCharge["status"] | null> {
  const { data, error } = await deps.admin
    .from("place_bid_fee_charges")
    .select("*")
    .eq("place_id", placeId)
    .eq("livemode", deps.livemode)
    .neq("status", "paid")
    .maybeSingle();
  if (error) throw new Error(`place_bid_fee_charges: ${error.message}`);
  const charge = data as BidFeeCharge | null;
  if (!charge) return null;
  if (charge.status !== "failed" && charge.status !== "no_card") return charge.status;
  return await chargeStatement(deps, charge);
}

// ── The card the place keeps with Mesita ────────────────────────────────────

/** The place's Stripe customer on Mesita's account in this mode, created once
 *  (the idempotency key makes two tabs share one). */
export async function ensureFeeCustomer(
  deps: { admin: SupabaseClient; stripe: StripeCall; livemode: boolean },
  placeId: string,
  placeName: string,
  userId: string,
): Promise<string> {
  const existing = await readCard(deps.admin, placeId, deps.livemode);
  if (existing) return existing.stripe_customer;
  const customer = await deps.stripe("POST", "customers", {
    name: placeName,
    metadata: { place_id: placeId, kind: "bid_fee" },
  }, { idempotencyKey: `bid-fee-customer:${placeId}:${deps.livemode}` });
  const id = String(customer.id ?? "");
  if (!id) throw new Error("customer_create: no id");
  const { error } = await deps.admin.from("place_fee_cards").upsert(
    { place_id: placeId, livemode: deps.livemode, stripe_customer: id, added_by: userId, updated_at: new Date().toISOString() },
    { onConflict: "place_id,livemode", ignoreDuplicates: true },
  );
  if (error) throw new Error(`place_fee_cards: ${error.message}`);
  return (await readCard(deps.admin, placeId, deps.livemode))?.stripe_customer ?? id;
}

/** A Checkout session in setup mode: the owner saves a card, Stripe sends
 *  them back to `returnUrl` with `fee_card=saved`. */
export async function startCardSetup(
  deps: { stripe: StripeCall },
  customer: string,
  placeId: string,
  returnUrl: string,
): Promise<string> {
  const join = returnUrl.includes("?") ? "&" : "?";
  const session = await deps.stripe("POST", "checkout/sessions", {
    mode: "setup",
    customer,
    currency: "mxn",
    payment_method_types: ["card"],
    success_url: `${returnUrl}${join}fee_card=saved`,
    cancel_url: returnUrl,
    metadata: { place_id: placeId, kind: "bid_fee_card" },
    setup_intent_data: { metadata: { place_id: placeId, kind: "bid_fee_card" } },
  });
  const url = String(session.url ?? "");
  if (!url) throw new Error("checkout_session: no url");
  return url;
}

export type SavedCard = { payment_method: string; brand: string | null; last4: string | null };

/** Stores the newest card on the place's customer as the card the monthly
 *  charge uses. Called when the owner is back from the card page (web lands
 *  on Payments; the phone's browser closes), so no session id is needed: the
 *  customer is the place's own, made by ensureFeeCustomer. */
export async function saveNewestCard(
  deps: { admin: SupabaseClient; stripe: StripeCall; livemode: boolean },
  placeId: string,
): Promise<SavedCard | "no_customer" | "no_card"> {
  const card = await readCard(deps.admin, placeId, deps.livemode);
  if (!card) return "no_customer";
  const list = await deps.stripe("GET", `customers/${card.stripe_customer}/payment_methods`, { type: "card", limit: 1 });
  const pm = ((list.data ?? []) as Record<string, unknown>[])[0];
  const pmId = typeof pm?.id === "string" ? pm.id : "";
  if (!pmId) return "no_card";
  const c = (pm.card ?? null) as { brand?: unknown; last4?: unknown } | null;
  const saved: SavedCard = {
    payment_method: pmId,
    brand: typeof c?.brand === "string" ? c.brand : null,
    last4: typeof c?.last4 === "string" ? c.last4 : null,
  };
  if (pmId !== card.payment_method) {
    await deps.stripe("POST", `customers/${card.stripe_customer}`, { invoice_settings: { default_payment_method: pmId } });
    const { error } = await deps.admin.from("place_fee_cards").update({
      payment_method: saved.payment_method,
      card_brand: saved.brand,
      card_last4: saved.last4,
      updated_at: new Date().toISOString(),
    }).eq("place_id", placeId).eq("livemode", deps.livemode);
    if (error) throw new Error(`place_fee_cards: ${error.message}`);
  }
  return saved;
}

// ── What Business › Payments shows ──────────────────────────────────────────

export type BidFeeView = {
  owed_cents: number;
  /** The place's currency, upper case (MXN, USD …). */
  currency: string;
  open: { amount_cents: number; status: BidFeeCharge["status"]; tried_at: string | null } | null;
  paused: boolean;
  last_paid: { amount_cents: number; paid_at: string } | null;
  card: { brand: string | null; last4: string | null } | null;
};

/** place_bid_fee_summary's jsonb as the Payments page reads it. */
export function bidFeeViewOf(raw: unknown): BidFeeView {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const open = r.open as Record<string, unknown> | null | undefined;
  const last = r.last_paid as Record<string, unknown> | null | undefined;
  const card = r.card as Record<string, unknown> | null | undefined;
  const openStatus = open ? String(open.status) as BidFeeCharge["status"] : null;
  const openCents = open ? Number(open.amount_cents ?? 0) : 0;
  return {
    owed_cents: Number(r.unstated_cents ?? 0) + openCents,
    currency: typeof r.currency === "string" && /^[a-z]{3}$/i.test(r.currency) ? r.currency.toUpperCase() : "MXN",
    open: open ? { amount_cents: openCents, status: openStatus!, tried_at: (open.tried_at as string | null) ?? null } : null,
    paused: openStatus === "failed" || openStatus === "no_card",
    last_paid: last ? { amount_cents: Number(last.amount_cents ?? 0), paid_at: String(last.paid_at ?? "") } : null,
    card: card ? { brand: (card.brand as string | null) ?? null, last4: (card.last4 as string | null) ?? null } : null,
  };
}

/** Is the place paused for an unpaid fee in this mode? A failed read is not
 *  a pause here: wallet_bid_open is the gate that holds. */
export async function bidFeePaused(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<boolean> {
  const { data, error } = await admin
    .from("place_bid_fee_charges")
    .select("id")
    .eq("place_id", placeId)
    .eq("livemode", livemode)
    .in("status", ["failed", "no_card"])
    .limit(1);
  if (error) {
    console.error("[bid-fee] pause read failed:", error.message);
    return false;
  }
  return (data ?? []).length > 0;
}
