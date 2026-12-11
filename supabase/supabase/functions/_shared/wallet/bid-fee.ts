// MESITA-6648: Mesita's 10% on bids, charged to the place's card once a month
// (parent MESITA-6645; Pato, 2026-12-10, "Monthly charge"). A bid's charge
// carries no application fee (a US platform cannot take one from a Mexican
// account), so each bid row stores its fee as owed (`fee_collected =
// invoice`) and this module collects it on Mesita's own Stripe account.
//
//   - The statement (SQL place_bid_fee_statement_open): every bid row paid
//     before the 1st of this month in Mexico City that no charge has stated
//     yet. Under MX$10 it waits and carries forward. One unpaid per place.
//   - The charge: one off-session PaymentIntent against the card the owner
//     added (place_fee_cards), idempotency key per charge and attempt.
//   - Unpaid (failed, or no card): wallet_bid_open refuses the place and the
//     place screen hides Bid Credits, until a charge succeeds. Adding a card
//     retries at once (business-fee-card-sync); the cron retries daily.
//
// Behind the `bid_fee_charge` flag: off, the cron states and charges nothing
// and the Payments page shows no Mesita fee row. Docs › Credits › Mesita's fee.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";

/** Stripe's smallest MXN charge is MX$10.00; less waits for next month. */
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
 *  PaymentIntent, a network retry of the same attempt is the same one. */
export function chargeKey(chargeId: string, attempt: number): string {
  return `bid-fee:${chargeId}:${attempt}`;
}

/** A PaymentIntent's status as the charge's next status. `processing` and an
 *  unknown status stay pending, read again on the next run. */
export function statusOfIntent(pi: Record<string, unknown>): "paid" | "failed" | "pending" {
  const s = String(pi.status ?? "");
  if (s === "succeeded") return "paid";
  if (s === "requires_payment_method" || s === "requires_action" || s === "canceled" || s === "requires_confirmation") {
    return "failed";
  }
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

async function writeCharge(admin: SupabaseClient, id: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await admin.from("place_bid_fee_charges").update(patch).eq("id", id);
  if (error) throw new Error(`place_bid_fee_charges: ${error.message}`);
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

/** Charges one unpaid statement once: no card → no_card; a decline → failed;
 *  success → paid. A charge whose last attempt is still processing is read
 *  back from Stripe instead of charged again. */
export async function chargeStatement(deps: BidFeeDeps, charge: BidFeeCharge): Promise<BidFeeCharge["status"]> {
  const { admin, stripe } = deps;
  const now = deps.now().toISOString();
  if (charge.status === "paid") return "paid";
  if (!stripe) throw new Error("stripe_off");

  if (charge.status === "pending" && charge.stripe_payment_intent_id) {
    const pi = await stripe("GET", `payment_intents/${charge.stripe_payment_intent_id}`);
    const next = statusOfIntent(pi);
    if (next === "paid") await writeCharge(admin, charge.id, { status: "paid", paid_at: now, last_error: null });
    if (next === "failed") await writeCharge(admin, charge.id, { status: "failed", last_error: lastError(pi) });
    if (next !== "pending") return next;
    return "pending";
  }

  const card = await readCard(admin, charge.place_id, charge.livemode);
  if (!card?.payment_method) {
    await writeCharge(admin, charge.id, { status: "no_card", tried_at: now, last_error: "no_card" });
    return "no_card";
  }

  const attempt = charge.attempts + 1;
  await writeCharge(admin, charge.id, { attempts: attempt, tried_at: now });
  try {
    const pi = await stripe("POST", "payment_intents", {
      amount: charge.amount_cents,
      currency: charge.currency,
      customer: card.stripe_customer,
      payment_method: card.payment_method,
      off_session: true,
      confirm: true,
      description: "Mesita fee on bids",
      metadata: { place_id: charge.place_id, bid_fee_charge_id: charge.id, kind: "bid_fee" },
    }, { idempotencyKey: chargeKey(charge.id, attempt) });
    const next = statusOfIntent(pi);
    await writeCharge(admin, charge.id, {
      stripe_payment_intent_id: String(pi.id ?? "") || null,
      status: next,
      paid_at: next === "paid" ? now : null,
      last_error: next === "failed" ? lastError(pi) : null,
    });
    return next;
  } catch (err) {
    // A card error is a decline: the place is paused until it pays. Anything
    // else (Stripe down, a network cut) leaves it pending for the next run.
    if (err instanceof StripeError && (err.type === "card_error" || err.httpStatus === 402)) {
      await writeCharge(admin, charge.id, { status: "failed", last_error: err.code || err.message });
      return "failed";
    }
    throw err;
  }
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

/** After the owner adds a card: an unpaid charge is tried again at once, so a
 *  paused place takes bids as soon as it pays. */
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
  const fresh: BidFeeCharge = { ...charge, status: "pending", stripe_payment_intent_id: null };
  await writeCharge(deps.admin, charge.id, { status: "pending", stripe_payment_intent_id: null });
  return await chargeStatement(deps, fresh);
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
 *  them back to `returnUrl` with `{CHECKOUT_SESSION_ID}` filled in. */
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
    success_url: `${returnUrl}${join}fee_card_session={CHECKOUT_SESSION_ID}`,
    cancel_url: returnUrl,
    metadata: { place_id: placeId, kind: "bid_fee_card" },
    setup_intent_data: { metadata: { place_id: placeId, kind: "bid_fee_card" } },
  });
  const url = String(session.url ?? "");
  if (!url) throw new Error("checkout_session: no url");
  return url;
}

export type SavedCard = { payment_method: string; brand: string | null; last4: string | null };

/** Reads a finished setup session and stores its card as the place's card.
 *  Refuses a session of another place or another customer. */
export async function saveCardFromSession(
  deps: { admin: SupabaseClient; stripe: StripeCall; livemode: boolean },
  placeId: string,
  sessionId: string,
): Promise<SavedCard | "not_this_place" | "not_finished"> {
  const card = await readCard(deps.admin, placeId, deps.livemode);
  const session = await deps.stripe("GET", `checkout/sessions/${encodeURIComponent(sessionId)}`, {
    expand: ["setup_intent.payment_method"],
  });
  const meta = (session.metadata ?? {}) as Record<string, unknown>;
  if (meta.place_id !== placeId || !card || session.customer !== card.stripe_customer) return "not_this_place";
  const si = session.setup_intent as Record<string, unknown> | null;
  if (!si || si.status !== "succeeded") return "not_finished";
  const pm = si.payment_method as Record<string, unknown> | string | null;
  const pmId = typeof pm === "string" ? pm : String(pm?.id ?? "");
  if (!pmId) return "not_finished";
  const c = (typeof pm === "object" && pm ? pm.card : null) as { brand?: unknown; last4?: unknown } | null;
  const saved: SavedCard = {
    payment_method: pmId,
    brand: typeof c?.brand === "string" ? c.brand : null,
    last4: typeof c?.last4 === "string" ? c.last4 : null,
  };
  await deps.stripe("POST", `customers/${card.stripe_customer}`, {
    invoice_settings: { default_payment_method: pmId },
  });
  const { error } = await deps.admin.from("place_fee_cards").update({
    payment_method: saved.payment_method,
    card_brand: saved.brand,
    card_last4: saved.last4,
    updated_at: new Date().toISOString(),
  }).eq("place_id", placeId).eq("livemode", deps.livemode);
  if (error) throw new Error(`place_fee_cards: ${error.message}`);
  return saved;
}

// ── What Business › Payments shows ──────────────────────────────────────────

export type BidFeeView = {
  owed_cents: number;
  currency: "MXN";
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
    currency: "MXN",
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
