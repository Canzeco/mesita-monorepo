// Premier bought in Mesita Business: a yearly Stripe subscription on
// Mesita's own account (MESITA-7478, Pato 2026-12-19: "from guest app ...
// one-time purchase, no subscription, from business app is actually a
// subscription"). The guest doors keep selling the one-time year
// (refill-checkout.ts).
//
// One rule keeps it small: a paid invoice adds a year to the same paid-days
// ledger a one-time year uses (place_manual_premier, through
// premier_add_days, keyed `subscription-invoice:<invoice id>`). The level,
// the ranking and the Upgrades table read those days and nothing here.
// Stripe owns the renewal date; public.premier_subscriptions mirrors one
// subscription per row, and this module is its one writer.
//
//   startOwnerSubscription   business-premier-start: the owner's Checkout in
//                            mode `subscription`. A place with paid days left
//                            starts with a trial to the day they end, so no
//                            day is paid twice.
//   syncSubscription         reads Stripe and settles the row. Every runner
//                            calls it: the page's read, Stripe's webhook and
//                            cron-premier-sync. It adds the year of each paid
//                            invoice once, and turns renewal off when the
//                            payer no longer owns the place (a move, a
//                            transfer, a closed account) or the place is
//                            Disabled or archived.
//   setOwnerRenewal          business-premier-renewal: the payer turns
//                            renewal off (Premier stays until the paid days
//                            end, nothing refunded) or back on.
//
// Renewal is only ever turned off with cancel_at_period_end, never with
// Stripe's DELETE, which would stop collection of the customer's other
// invoices (keep-collection.ts).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { errorMessage } from "../core/errors.ts";
import { flagOn } from "../core/flags.ts";
import { failWithRequestId, json } from "../core/http.ts";
import { ownerOnly } from "../business/place-access.ts";
import { boostLivemode, boostStripeKey, type StripeCall, stripeClient, StripeError, stripeObjectId } from "../integrations/stripe/stripe.ts";
import { premierPackForCharge, PRICES_UNREADABLE } from "../pricing/platform-prices.ts";
import { isUuid } from "../places/place-id.ts";
import { CHECKOUT_TTL_SEC, PREMIER_CURRENCY } from "./boost.ts";
import { ensureCustomer } from "./boost-writes.ts";
import { checkRefill, parseRefillStart, type RefillCheck, REFILL_PACK_DAYS, REFILL_REFUSED, shortDay } from "./premier-purchase.ts";
import { isPlaceOwner, isPremierPageUrl, refillSeats, type RefillStripe } from "./refill-checkout.ts";
import { othersCheckoutOpen, type PurchaseState } from "./refill-read.ts";
import { liveSubscription, renews, SUBSCRIPTION_COLUMNS, type SubscriptionRow, type SubscriptionStatus } from "./premier-subscription-read.ts";

type Obj = Record<string, unknown>;

const TABLE = "premier_subscriptions";
const DOOR = "business-premier-start";
const DAY_MS = 86_400_000;
/** Stripe's Checkout takes a trial end at least 48 hours ahead. */
const MIN_TRIAL_MS = 49 * 3_600_000;
/** Stripe's longest trial is 730 days. */
const MAX_TRIAL_MS = 729 * DAY_MS;
/** A row read from Stripe this recently is not read again by a page. */
const FRESH_MS = 10 * 60_000;

export const SUBSCRIBED = {
  ok: false,
  code: "subscribed",
  error: "This place already renews Premier by itself.",
} as const;

function envStripe(): RefillStripe {
  const key = boostStripeKey();
  return { stripe: key ? stripeClient(key) : null, livemode: boostLivemode() };
}

// ── The row's writes ───────────────────────────────────────────────────────

async function patchRow(admin: SupabaseClient, row: SubscriptionRow, patch: Partial<SubscriptionRow>): Promise<SubscriptionRow> {
  const { error } = await admin.from(TABLE).update(patch).eq("id", row.id);
  if (error) throw new Error(`premier_subscriptions_write: ${error.message}`);
  return { ...row, ...patch };
}

// ── What Stripe says ───────────────────────────────────────────────────────

/** Mesita's status for a Stripe subscription status. Pure. */
export function statusOf(stripeStatus: unknown): SubscriptionStatus {
  switch (stripeStatus) {
    case "trialing":
    case "active":
      return "active";
    case "past_due":
    case "unpaid":
    case "incomplete":
    case "paused":
      return "past_due";
    default:
      return "ended";
  }
}

/** The next charge (or the end): the subscription's, or its item's on newer
 *  API versions. Pure. */
export function periodEndOf(sub: Obj): string | null {
  const item = (((sub.items as Obj | undefined)?.data ?? []) as Obj[])[0];
  const sec = typeof sub.current_period_end === "number" ? sub.current_period_end : item?.current_period_end;
  return typeof sec === "number" ? new Date(sec * 1000).toISOString() : null;
}

/** The days one paid invoice adds: its own period, 365 or 366 (a leap year
 *  must not leave a day uncovered before the next charge). Pure. */
export function invoiceDays(invoice: Obj): number {
  const line = (((invoice.lines as Obj | undefined)?.data ?? []) as Obj[])[0];
  const period = (line?.period ?? {}) as { start?: unknown; end?: unknown };
  if (typeof period.start !== "number" || typeof period.end !== "number") return REFILL_PACK_DAYS;
  return (period.end - period.start) * 1000 >= 365.5 * DAY_MS ? 366 : REFILL_PACK_DAYS;
}

const requestIdOf = (invoiceId: string) => `subscription-invoice:${invoiceId}`;

/** Adds the year of every paid invoice not added yet, oldest first. A trial's
 *  US$0 invoice adds nothing. Answers the newest invoice added and the code
 *  of a year the place refused. */
async function grantPaidInvoices(
  admin: SupabaseClient,
  stripe: StripeCall,
  row: SubscriptionRow,
  subId: string,
): Promise<{ last: string | null; refused: string | null }> {
  const list = await stripe("GET", "invoices", { subscription: subId, status: "paid", limit: 10 });
  const paid = ((list.data ?? []) as Obj[])
    .filter((inv) => typeof inv.id === "string" && typeof inv.amount_paid === "number" && inv.amount_paid > 0 && inv.currency === row.currency)
    .sort((a, b) => Number(a.created ?? 0) - Number(b.created ?? 0));
  const newest = paid.at(-1);
  if (!newest || newest.id === row.last_invoice_id) return { last: row.last_invoice_id, refused: row.refusal_code };
  let last = row.last_invoice_id;
  let refused = row.refusal_code;
  for (const inv of paid) {
    const { data, error } = await admin.rpc("premier_add_days", {
      p_place_id: row.place_id,
      p_tier: 1,
      p_days: invoiceDays(inv),
      p_source: "purchase",
      p_by: row.consumer_id ?? "subscription",
      p_request_id: requestIdOf(String(inv.id)),
    });
    if (error) throw new Error(`premier_add_days: ${error.message}`);
    const res = (data ?? {}) as { result?: string; code?: string; replayed?: boolean };
    console.log("[premier-subscription] invoice", JSON.stringify({ subscription_row: row.id, place: row.place_id, invoice: inv.id, result: res.result, code: res.code ?? null, replayed: res.replayed ?? null }));
    if (res.result === "ok") {
      last = String(inv.id);
    } else {
      // Paid for a year the place cannot take: nothing is added, and Pato
      // refunds it in Stripe (as a one-time purchase's refund_needed).
      refused = res.code ?? "refused";
      console.error("[premier-subscription] refund_needed", JSON.stringify({ subscription_row: row.id, place: row.place_id, invoice: inv.id, code: refused }));
    }
  }
  return { last, refused };
}

/** Why this subscription must stop renewing, or null: the payer no longer
 *  owns the place, or the place is Disabled or archived. A failed read
 *  answers null: renewal is never stopped on a guess. */
async function stopReason(admin: SupabaseClient, row: SubscriptionRow, nowMs: number): Promise<"owner_changed" | "place_off" | null> {
  try {
    const seats = await refillSeats(admin, row.place_id);
    if (!isPlaceOwner(seats, row.consumer_id, nowMs)) return "owner_changed";
    const check = await checkRefill(admin, row.place_id, 1, { upgradeOk: true });
    if (check.code === "archived" || check.code === "unlisted" || check.code === "not_found") return "place_off";
    return null;
  } catch (err) {
    console.error("[premier-subscription] stop_check_failed", JSON.stringify({ subscription_row: row.id, error: errorMessage(err) }));
    return null;
  }
}

const isGone = (err: unknown) => err instanceof StripeError && (err.httpStatus === 404 || err.code === "resource_missing");

/** Reads Stripe and settles one row; answers the row after. Idempotent: a
 *  year is added once per invoice (premier_add_days' request id), and every
 *  write is the row's state as Stripe has it now. */
export async function syncSubscription(admin: SupabaseClient, stripe: StripeCall, row: SubscriptionRow, nowMs: number = Date.now()): Promise<SubscriptionRow> {
  if (row.status === "ended" || row.status === "expired") return row;
  const stamp = new Date(nowMs).toISOString();

  // ── A Checkout not paid yet ────────────────────────────────────────────
  let subId = row.stripe_subscription_id;
  if (!subId) {
    const sessionId = row.stripe_checkout_session_id;
    if (!sessionId) {
      // The start died before its Checkout existed: nothing can be paid.
      if (nowMs - Date.parse(row.created_at) > CHECKOUT_TTL_SEC * 1000) return await patchRow(admin, row, { status: "expired", synced_at: stamp });
      return row;
    }
    const session = await stripe("GET", `checkout/sessions/${encodeURIComponent(sessionId)}`);
    if (session.mode !== "subscription" || session.client_reference_id !== row.id || session.livemode !== row.livemode) {
      console.error("[premier-subscription] session_mismatch", JSON.stringify({ subscription_row: row.id, session_id: sessionId }));
      return row;
    }
    if (session.status === "expired") return await patchRow(admin, row, { status: "expired", synced_at: stamp });
    if (session.status !== "complete") return row;
    subId = stripeObjectId(session.subscription);
    if (!subId) return row;
  }

  // ── The subscription ───────────────────────────────────────────────────
  let sub: Obj;
  try {
    sub = await stripe("GET", `subscriptions/${encodeURIComponent(subId)}`);
  } catch (err) {
    if (!isGone(err)) throw err;
    return await patchRow(admin, row, { status: "ended", stripe_subscription_id: subId, invoice_url: null, synced_at: stamp });
  }
  const status = statusOf(sub.status);
  let off = sub.cancel_at_period_end === true || typeof sub.cancel_at === "number";
  let reason: SubscriptionRow["stop_reason"] = off ? (row.stop_reason ?? "owner") : null;

  // The paid years first: money taken is days owed, whatever comes next.
  const granted = await grantPaidInvoices(admin, stripe, { ...row, stripe_subscription_id: subId }, subId);

  if (status !== "ended" && !off) {
    const why = granted.refused && granted.refused !== row.refusal_code ? "place_off" : await stopReason(admin, row, nowMs);
    if (why) {
      await stripe("POST", `subscriptions/${encodeURIComponent(subId)}`, { cancel_at_period_end: true });
      off = true;
      reason = why;
      console.log("[premier-subscription] renewal_stopped", JSON.stringify({ subscription_row: row.id, place: row.place_id, reason: why }));
    }
  }

  // A failed renewal: Stripe's page where the owner pays it.
  let invoiceUrl: string | null = null;
  if (status === "past_due") {
    const open = await stripe("GET", "invoices", { subscription: subId, status: "open", limit: 1 });
    const url = ((open.data ?? []) as Obj[])[0]?.hosted_invoice_url;
    invoiceUrl = typeof url === "string" ? url : null;
  }

  return await patchRow(admin, row, {
    status,
    stripe_subscription_id: subId,
    current_period_end: periodEndOf(sub) ?? row.current_period_end,
    cancel_at_period_end: off,
    stop_reason: reason,
    invoice_url: invoiceUrl,
    last_invoice_id: granted.last,
    refusal_code: granted.refused,
    synced_at: stamp,
  });
}

/** The row a Stripe object names, for the webhook: by Mesita's row id in its
 *  metadata, else by the subscription's id. */
export async function subscriptionRowOf(admin: SupabaseClient, ids: { rowId?: unknown; subscriptionId?: string | null }): Promise<SubscriptionRow | null> {
  const by = isUuid(ids.rowId) ? { column: "id", value: ids.rowId } : ids.subscriptionId ? { column: "stripe_subscription_id", value: ids.subscriptionId } : null;
  if (!by) return null;
  const { data, error } = await admin.from(TABLE).select(SUBSCRIPTION_COLUMNS).eq(by.column, by.value).maybeSingle();
  if (error) throw new Error(`premier_subscriptions: ${error.message}`);
  return (data ?? null) as unknown as SubscriptionRow | null;
}

/** cron-premier-sync's step: every live row not read from Stripe in the last
 *  `staleMs`, oldest read first. A Checkout younger than `graceMs` is still
 *  the owner's to finish. */
export async function sweepSubscriptions(
  admin: SupabaseClient,
  stripe: StripeCall,
  livemode: boolean,
  limit: number,
  nowMs: number = Date.now(),
  staleMs: number = 6 * 3_600_000,
  graceMs: number = 2 * 60_000,
): Promise<{ synced: number; failed: number }> {
  const { data, error } = await admin
    .from(TABLE)
    .select(SUBSCRIPTION_COLUMNS)
    .eq("livemode", livemode)
    .in("status", ["open", "active", "past_due"])
    .order("synced_at", { ascending: true, nullsFirst: true })
    .limit(limit);
  if (error) throw new Error(`premier_subscriptions: ${error.message}`);
  const counts = { synced: 0, failed: 0 };
  for (const row of (data ?? []) as unknown as SubscriptionRow[]) {
    const due = row.status === "open"
      ? nowMs - Date.parse(row.created_at) > graceMs
      : row.status === "past_due" || !row.synced_at || nowMs - Date.parse(row.synced_at) > staleMs ||
        (row.current_period_end !== null && Date.parse(row.current_period_end) <= nowMs);
    if (!due) continue;
    try {
      await syncSubscription(admin, stripe, row, nowMs);
      counts.synced++;
    } catch (err) {
      counts.failed++;
      console.error("[premier-subscription] sweep", row.id, errorMessage(err));
    }
  }
  return counts;
}

// ── The start: business-premier-start ──────────────────────────────────────

/** The day a new subscription first charges: the end of the place's paid
 *  days when that is far enough ahead for Stripe's trial, else null (now).
 *  `check.until` is the end after one more year, so the paid days end a year
 *  before it. Pure. */
export function firstChargeAt(check: Pick<RefillCheck, "kind" | "until">, nowMs: number): number | null {
  if (check.kind !== "renew") return null;
  const paidUntil = Date.parse(check.until) - REFILL_PACK_DAYS * DAY_MS;
  if (!Number.isFinite(paidUntil) || paidUntil - nowMs < MIN_TRIAL_MS) return null;
  return Math.min(paidUntil, nowMs + MAX_TRIAL_MS);
}

const refused = (code: string, status = 200) =>
  json({ ok: false, code, error: REFILL_REFUSED[code] ?? "This place can't take Premier right now." }, status);

/** business-premier-start past the Google door: the flag, the body, the
 *  owner's own seat, the place, then one Checkout in mode `subscription`.
 *  Body { place_id, tier: 1, return_url }: never a price. An editor, a
 *  super-admin or a Google account with no seat gets 403 owner_only before
 *  any row or Stripe call: the card that pays is the owner's. */
export async function startOwnerSubscription(
  ctx: { admin: SupabaseClient; user: AuthedUser },
  body: Record<string, unknown>,
  money: RefillStripe = envStripe(),
): Promise<Response> {
  const { admin, user } = ctx;
  if (!(await flagOn(admin, "genesis_premier_plans"))) {
    return json({ ok: false, code: "not_available", error: "Buying Premier here isn't available yet" }, 404);
  }
  const parsed = parseRefillStart(body);
  if (!parsed.ok) return json({ ok: false, code: parsed.code, error: parsed.error }, 400);
  const { start } = parsed;
  if (!isPremierPageUrl(start.returnUrl, start.placeId)) {
    return json({ ok: false, code: "return_url_invalid", error: "return_url is not this place's Premier page" }, 400);
  }

  let owner: boolean;
  try {
    owner = isPlaceOwner(await refillSeats(admin, start.placeId), user.id);
  } catch (err) {
    return failWithRequestId(DOOR, "Couldn't check your access. Try again.", err);
  }
  if (!owner) return ownerOnly();

  const check = await checkRefill(admin, start.placeId, start.tier, { upgradeOk: true });
  // The paid-days cap is a one-time year's rule: a subscription first charges
  // when the paid days end, so it never queues past it.
  if (check.result !== "ok" && check.code !== "cap_reached") return refused(check.code ?? "not_found");

  const { stripe, livemode } = money;
  if (!stripe) return json({ ok: false, code: "stripe_unavailable", error: REFILL_REFUSED.stripe_unavailable }, 503);
  const nowMs = Date.now();

  // One live row per place: resume the owner's own open Checkout, or refuse.
  let existing = await liveSubscription(admin, start.placeId, livemode);
  if (existing) {
    try {
      existing = await syncSubscription(admin, stripe, existing, nowMs);
    } catch (err) {
      console.error(`[${DOOR}] sync_failed`, JSON.stringify({ subscription_row: existing.id, error: errorMessage(err) }));
    }
    if (existing.status === "active" || existing.status === "past_due") return json(SUBSCRIBED);
    if (existing.status === "open") {
      if (existing.consumer_id === user.id && existing.stripe_checkout_session_id) {
        const session = await stripe("GET", `checkout/sessions/${encodeURIComponent(existing.stripe_checkout_session_id)}`);
        if (session.status === "open" && typeof session.url === "string") return json({ ok: true, url: session.url, resumed: true });
      }
      return refused("in_progress", 409);
    }
  }
  // A one-time year someone is paying for right now would land on top.
  if (await othersCheckoutOpen(admin, start.placeId, livemode, null, nowMs)) return refused("in_progress", 409);

  let cents: number;
  try {
    cents = (await premierPackForCharge(admin))[start.tier];
  } catch (err) {
    console.error(`[${DOOR}] prices_unavailable`, JSON.stringify({ place_id: start.placeId, error: errorMessage(err) }));
    return json(PRICES_UNREADABLE, 503);
  }
  const trialEnd = firstChargeAt(check, nowMs);
  console.log(`[${DOOR}] priced`, JSON.stringify({ place_id: start.placeId, kind: "subscription", charge_cents: cents, first_charge_at: trialEnd ? new Date(trialEnd).toISOString() : null }));

  const { data: inserted, error: insertErr } = await admin
    .from(TABLE)
    .insert({ place_id: start.placeId, consumer_id: user.id, status: "open", livemode, amount_cents: cents, currency: PREMIER_CURRENCY })
    .select(SUBSCRIPTION_COLUMNS)
    .single();
  if (insertErr || !inserted) {
    // The one-live index: another start got there first.
    if ((insertErr as { code?: string } | null)?.code === "23505") return refused("in_progress", 409);
    return failWithRequestId(DOOR, "Couldn't start the payment. Try again.", insertErr?.message ?? "no row", { step: "subscription_insert", place_id: start.placeId });
  }
  const row = inserted as unknown as SubscriptionRow;

  try {
    const customer = await ensureCustomer(admin, stripe, user.id, user.email ?? null, livemode);
    const session = await stripe(
      "POST",
      "checkout/sessions",
      subscriptionCheckoutParams({
        customer,
        rowId: row.id,
        placeId: start.placeId,
        consumerId: user.id,
        placeName: check.name ?? "Mesita place",
        returnUrl: start.returnUrl,
        nowSec: Math.floor(nowMs / 1000),
        cents,
        trialEndSec: trialEnd ? Math.floor(trialEnd / 1000) : null,
      }),
      { idempotencyKey: `premier-subscription-checkout:${row.id}` },
    );
    const sessionId = String(session.id ?? "");
    if (sessionId && typeof session.url === "string") {
      await patchRow(admin, row, { stripe_checkout_session_id: sessionId });
      return json({
        ok: true,
        url: session.url,
        mode: "subscription",
        ...(trialEnd ? { first_charge_at: new Date(trialEnd).toISOString(), notice: `Your card is first charged on ${shortDay(new Date(trialEnd).toISOString())}, when the paid year ends` } : {}),
      });
    }
  } catch (err) {
    console.error(`[${DOOR}]`, errorMessage(err));
  }
  await patchRow(admin, row, { status: "expired" }).catch((err: unknown) => console.error(`[${DOOR}] close_failed`, errorMessage(err)));
  const requestId = crypto.randomUUID();
  console.error(`[${DOOR}] checkout_failed`, JSON.stringify({ request_id: requestId, subscription_row: row.id }));
  return json({ ok: false, error: "Couldn't open checkout. Try again.", request_id: requestId }, 502);
}

/** The Checkout of one subscription: one yearly line that names the place,
 *  card only, and a trial to `trialEndSec` when the place has paid days left.
 *  The metadata rides on the Session and on the Subscription. Pure. */
export function subscriptionCheckoutParams(args: {
  customer: string;
  rowId: string;
  placeId: string;
  consumerId: string;
  placeName: string;
  returnUrl: string;
  nowSec: number;
  cents: number;
  trialEndSec: number | null;
}): Record<string, unknown> {
  const sep = args.returnUrl.includes("?") ? "&" : "?";
  const metadata = {
    mesita_kind: "premier_subscription",
    subscription_row_id: args.rowId,
    place_id: args.placeId,
    consumer_id: args.consumerId,
  };
  return {
    mode: "subscription",
    payment_method_types: ["card"],
    customer: args.customer,
    client_reference_id: args.rowId,
    // The page's `?refill=` return: it polls the read until this settles.
    success_url: `${args.returnUrl}${sep}refill={CHECKOUT_SESSION_ID}`,
    cancel_url: args.returnUrl,
    expires_at: args.nowSec + CHECKOUT_TTL_SEC,
    metadata,
    line_items: [{
      quantity: 1,
      price_data: {
        currency: PREMIER_CURRENCY,
        unit_amount: args.cents,
        recurring: { interval: "year" },
        product_data: { name: `Mesita Premier · Shows up higher · ${args.placeName}`.slice(0, 250) },
      },
    }],
    subscription_data: {
      metadata,
      ...(args.trialEndSec ? { trial_end: args.trialEndSec } : {}),
    },
  };
}

// ── Renewal off and on: business-premier-renewal ───────────────────────────

/** business-premier-renewal past the Google door. Body { place_id, renew }.
 *  Only the owner whose card pays may change it: 403 owner_only otherwise.
 *  Off: Premier stays until the paid days end, nothing is refunded, nothing
 *  is charged again. On: only while Stripe is still collecting. */
export async function setOwnerRenewal(
  ctx: { admin: SupabaseClient; user: AuthedUser },
  body: Record<string, unknown>,
  money: RefillStripe = envStripe(),
): Promise<Response> {
  const { admin, user } = ctx;
  if (!isUuid(body.place_id)) return json({ ok: false, code: "place_invalid", error: "place_id must be a Mesita place id" }, 400);
  if (typeof body.renew !== "boolean") return json({ ok: false, code: "renew_invalid", error: "renew must be true or false" }, 400);
  const placeId = body.place_id;
  const { stripe, livemode } = money;
  if (!stripe) return json({ ok: false, code: "stripe_unavailable", error: REFILL_REFUSED.stripe_unavailable }, 503);

  let owner: boolean;
  let row: SubscriptionRow | null;
  try {
    owner = isPlaceOwner(await refillSeats(admin, placeId), user.id);
    row = await liveSubscription(admin, placeId, livemode);
  } catch (err) {
    return failWithRequestId("business-premier-renewal", "Couldn't read the plan. Try again.", err);
  }
  if (!owner || (row && row.consumer_id !== user.id)) return ownerOnly();
  if (!row || row.status === "open" || !row.stripe_subscription_id) {
    return json({ ok: false, code: "no_subscription", error: "This place has no Premier subscription." }, 404);
  }
  if (body.renew && row.status !== "active") {
    return json({ ok: false, code: "past_due", error: "Pay the failed renewal first." }, 409);
  }

  try {
    await stripe("POST", `subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`, { cancel_at_period_end: !body.renew });
    row = await patchRow(admin, row, { cancel_at_period_end: !body.renew, stop_reason: body.renew ? null : "owner" });
    row = await syncSubscription(admin, stripe, row);
  } catch (err) {
    return failWithRequestId("business-premier-renewal", "Couldn't change the renewal. Try again.", err, { place_id: placeId });
  }
  console.log("[business-premier-renewal]", JSON.stringify({ place_id: placeId, subscription_row: row.id, renew: body.renew }));
  return json({ ok: true, subscription: subscriptionView(row, user.id) });
}

// ── What the Premier page reads ────────────────────────────────────────────

export type SubscriptionView = {
  status: "active" | "past_due";
  /** Will it charge again by itself? */
  renews: boolean;
  /** The next charge, or the end when it will not renew. */
  period_end: string | null;
  amount_cents: number;
  currency: string;
  /** The reader's own card pays it: they may turn renewal off and on. */
  mine: boolean;
  stop_reason: string | null;
  /** past_due and mine: Stripe's page to pay the failed renewal. */
  invoice_url?: string;
};

export function subscriptionView(row: SubscriptionRow | null, userId: string | null): SubscriptionView | null {
  if (!row || (row.status !== "active" && row.status !== "past_due")) return null;
  const mine = userId !== null && row.consumer_id === userId;
  return {
    status: row.status,
    renews: renews(row),
    period_end: row.current_period_end,
    amount_cents: row.amount_cents,
    currency: row.currency,
    mine,
    stop_reason: row.stop_reason,
    ...(mine && row.status === "past_due" && row.invoice_url ? { invoice_url: row.invoice_url } : {}),
  };
}

/** What the Subscribe button would do now. */
export type SubscribeOffer = {
  available: boolean;
  code?: string;
  price_cents: number;
  currency: string;
  /** Set when the place has paid days left: the card is first charged then. */
  first_charge_at: string | null;
};

/** The Subscribe offer for this reader. Pure. */
export function subscribeOffer(args: {
  row: SubscriptionRow | null;
  check: RefillCheck;
  owner: boolean;
  userId: string | null;
  busy: boolean;
  priceCents: number;
  nowMs: number;
}): SubscribeOffer {
  const { row, check } = args;
  const placeCode = check.result !== "ok" && check.code !== "cap_reached" ? (check.code ?? "not_found") : null;
  const code = placeCode ??
    (!args.owner
      ? "owner_only"
      : row && row.status !== "open"
      ? "subscribed"
      : (row && row.consumer_id !== args.userId) || args.busy
      ? "in_progress"
      : null);
  const first = firstChargeAt(check, args.nowMs);
  return {
    available: code === null,
    ...(code ? { code } : {}),
    price_cents: args.priceCents,
    currency: PREMIER_CURRENCY,
    first_charge_at: first ? new Date(first).toISOString() : null,
  };
}

/** The place's live row for the Premier page's read, read again from Stripe
 *  when it is open, past due, stale, or just back from Checkout. A Stripe
 *  failure shows the row as it stands: the cron settles it. */
export async function readSubscriptionForPage(
  admin: SupabaseClient,
  stripe: StripeCall | null,
  placeId: string,
  livemode: boolean,
  opts: { userId: string; sessionId: string | null; nowMs?: number },
): Promise<{ row: SubscriptionRow | null; purchase?: PurchaseState }> {
  const nowMs = opts.nowMs ?? Date.now();
  let row = await liveSubscription(admin, placeId, livemode);
  let back: SubscriptionRow | null = null;
  if (opts.sessionId) {
    if (row?.stripe_checkout_session_id === opts.sessionId) back = row;
    else {
      const { data, error } = await admin.from(TABLE).select(SUBSCRIPTION_COLUMNS).eq("place_id", placeId).eq("stripe_checkout_session_id", opts.sessionId).maybeSingle();
      if (error) throw new Error(`premier_subscriptions: ${error.message}`);
      back = (data ?? null) as unknown as SubscriptionRow | null;
    }
    if (back && back.consumer_id !== opts.userId) back = null;
  }
  const stale = row !== null &&
    (row.status !== "active" || back?.id === row.id || !row.synced_at || nowMs - Date.parse(row.synced_at) > FRESH_MS);
  if (row && stale && stripe) {
    const before = row;
    try {
      const after = await syncSubscription(admin, stripe, before, nowMs);
      if (back?.id === after.id) back = after;
      row = after.status === "ended" || after.status === "expired" ? null : after;
    } catch (err) {
      console.error("[premier-subscription] read_sync", before.id, errorMessage(err));
    }
  }
  return { row, ...(back ? { purchase: purchaseOf(back) } : {}) };
}

/** A subscription's Checkout as the page's purchase line. Pure. */
function purchaseOf(row: SubscriptionRow): PurchaseState {
  if (row.status === "open") return { status: "open", line: "Waiting for payment", tier: 1, ends_at: null };
  if (row.status === "expired") return { status: "expired", line: "Checkout expired, nothing charged", tier: 1, ends_at: null };
  return {
    status: "granted",
    line: row.current_period_end ? `Subscribed: Mesita Premier, next charge ${shortDay(row.current_period_end)}` : "Subscribed: Mesita Premier",
    tier: 1,
    ends_at: row.current_period_end,
  };
}
