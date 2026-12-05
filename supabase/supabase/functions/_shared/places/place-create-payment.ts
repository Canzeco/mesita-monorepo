// Paid place adds (MESITA-5180, Pato 2026-11-29: "it costs one dollar to
// create or add new place"). The ONE owner of place_creation_payments state:
// every move is one conditional UPDATE ... RETURNING through `PlaceCreateDb`,
// so two runners (Checkout's return in consumer-place-create-get, and
// cron-place-creates-sync) racing on one row move it once.
//
//   open ──Stripe paid──► paid ──claim──► creating ──ok──► created
//    │                     ▲                 │ temporary error, attempts < 3
//    │                     └─────────────────┘
//    │                                       └ final error / 3rd attempt ──► refund_pending ──► refunded
//    ├─ no session after 10 min · Stripe expired · cancel ──► expired      (refund_pending ──► disputed)
//    └─ cancel, but the session completed ──► paid
//
// The profile is created only from a paid row, by the shared create core
// (create-place.ts) with this row's id stamped on `places.creation_payment_id`,
// so a retried create that finds its own place moves to created instead of
// refunding (F1); a place another create made meanwhile refunds in full and
// opens that place. Three runners move a row: Stripe's webhook on Mesita's
// own account (webhook-stripe-platform-event, MESITA-5672), the return poll
// and the 5-minute cron. Each reads the session from Stripe and trusts only
// a session whose id, metadata row id, guest, amount, currency and mode all
// match the row; the webhook's payload only names the row. A refund or a
// dispute made in Stripe stamps a paid or created row (stampFromStripe).
//
// Paid adds never write place_open_events or place_creation_attempts, so the
// free path's monthly cap counts only free creates (M2). The account's daily
// add limit (places_added_per_account_day, create-quota.ts) is one count
// across every door: a paid start takes its slot on a fresh row, before
// Stripe is asked (MESITA-5764).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { CHECKOUT_TTL_SEC } from "../premier/boost.ts";
import { toStripeAmount } from "../wallet/money.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import {
  createMinimalPlace,
  type CreatePlaceOutcome,
  existingFromDuplicate,
  findPlaceByGooglePlaceId,
} from "./create-place.ts";
import { loadEnrichmentConfig } from "../enrich/enrichment-config.ts";
import { readOutcome } from "../core/rpc-outcome.ts";
import type { LimitTake } from "../core/limits.ts";
import { DAILY_ADD_REFUSAL } from "./create-quota.ts";

export const PLACE_CREATE_CURRENCY = "usd";
/** At most this many open Checkouts per guest (spec review 2). */
export const MAX_OPEN_PER_GUEST = 3;
/** A create runs at most this many times before the row refunds (F9/F10). */
export const CREATE_ATTEMPTS_MAX = 3;
/** A `creating` row older than this is re-claimed by the cron (F9). */
export const STUCK_CREATE_MS = 5 * 60_000;
/** An open row that never got a session expires after this (F3). */
export const SESSIONLESS_MS = 10 * 60_000;
/** Refund failures are logged as `refund_failed` from this count on. */
export const REFUND_ALERT_AT = 3;

export const PLACE_CREATE_STATUSES = [
  "open",
  "paid",
  "creating",
  "created",
  "refund_pending",
  "refunded",
  "expired",
  "disputed",
] as const;
export type PlaceCreateStatus = (typeof PLACE_CREATE_STATUSES)[number];

export type RefundReason = "create_failed" | "already_exists" | "verdict_failed";
/** A refund nobody here started: made in Stripe's dashboard (MESITA-5672). */
export const REFUNDED_IN_STRIPE = "refunded_in_stripe";

export type PlaceCreateRow = {
  id: string;
  consumer_id: string;
  google_place_id: string;
  name: string | null;
  amount_cents: number;
  currency: string;
  livemode: boolean;
  status: PlaceCreateStatus;
  checkout_session_id: string | null;
  payment_intent_id: string | null;
  stripe_charge_id: string | null;
  stripe_refund_id: string | null;
  expires_at: string | null;
  paid_at: string | null;
  claimed_at: string | null;
  create_attempts: number;
  refund_attempts: number;
  refund_reason: string | null;
  refunded_at: string | null;
  place_id: string | null;
  created_at: string;
};

export const ROW_COLUMNS =
  "id, consumer_id, google_place_id, name, amount_cents, currency, livemode, status, checkout_session_id, payment_intent_id, stripe_charge_id, stripe_refund_id, expires_at, paid_at, claimed_at, create_attempts, refund_attempts, refund_reason, refunded_at, place_id, created_at";

/** One structured log line per event: `[place-create] <event> {json}`. */
export function logEvent(event: string, fields: Record<string, unknown>, level: "log" | "error" = "log"): void {
  console[level](`[place-create] ${event}`, JSON.stringify(fields));
}

// ── The store ────────────────────────────────────────────────────────────

/** The WHERE of a conditional move: column equalities (null = IS NULL) and
 *  one optional `claimed_at < iso`. `status` is always named. */
export type Where = {
  status: PlaceCreateStatus;
  create_attempts?: number;
  refund_attempts?: number;
  checkout_session_id?: null;
  claimed_before?: string;
};

export type OpenResult =
  | { outcome: "inserted" | "reused"; row: PlaceCreateRow }
  | { outcome: "too_many" };

export interface PlaceCreateDb {
  get(id: string): Promise<PlaceCreateRow | null>;
  /** One conditional UPDATE ... RETURNING; null when the row did not match. */
  move(id: string, where: Where, patch: Partial<PlaceCreateRow>): Promise<PlaceCreateRow | null>;
  /** Rows due for the sweep, oldest first. */
  due(
    status: PlaceCreateStatus,
    livemode: boolean,
    limit: number,
    claimedBefore?: string,
  ): Promise<PlaceCreateRow[]>;
  /** place_create_open: the conditional insert (≤ 3 open, one per place). */
  open(args: { consumerId: string; googlePlaceId: string; name: string | null; amountCents: number; livemode: boolean }): Promise<OpenResult>;
  /** place_create_ip_take: one start from this address; false past the limit. */
  ipTake(ipKey: string, limit: number): Promise<boolean>;
  /** Rows started in the last hour, by status (the cron's decline-rate line). */
  hourStatuses(sinceIso: string, livemode: boolean): Promise<PlaceCreateStatus[]>;
}

const TABLE = "place_creation_payments";

export function supabasePlaceCreateDb(admin: SupabaseClient): PlaceCreateDb {
  return {
    async get(id) {
      const { data, error } = await admin.from(TABLE).select(ROW_COLUMNS).eq("id", id).maybeSingle();
      if (error) throw new Error(`place_create_read: ${error.message}`);
      return (data as PlaceCreateRow | null) ?? null;
    },
    async move(id, where, patch) {
      let q = admin
        .from(TABLE)
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("status", where.status);
      if (where.create_attempts !== undefined) q = q.eq("create_attempts", where.create_attempts);
      if (where.refund_attempts !== undefined) q = q.eq("refund_attempts", where.refund_attempts);
      if (where.checkout_session_id === null) q = q.is("checkout_session_id", null);
      if (where.claimed_before) q = q.lt("claimed_at", where.claimed_before);
      const { data, error } = await q.select(ROW_COLUMNS);
      if (error) throw new Error(`place_create_move(${where.status}→${patch.status ?? where.status}): ${error.message}`);
      return ((data ?? []) as PlaceCreateRow[])[0] ?? null;
    },
    async due(status, livemode, limit, claimedBefore) {
      let q = admin.from(TABLE).select(ROW_COLUMNS).eq("status", status).eq("livemode", livemode);
      if (claimedBefore) q = q.lt("claimed_at", claimedBefore);
      const { data, error } = await q.order("created_at", { ascending: true }).limit(limit);
      if (error) throw new Error(`place_create_due(${status}): ${error.message}`);
      return (data ?? []) as PlaceCreateRow[];
    },
    async open(args) {
      const { data, error } = await admin.rpc("place_create_open", {
        p_consumer_id: args.consumerId,
        p_google_place_id: args.googlePlaceId,
        p_name: args.name,
        p_amount_cents: args.amountCents,
        p_livemode: args.livemode,
        p_max_open: MAX_OPEN_PER_GUEST,
      });
      if (error) throw new Error(`place_create_open: ${error.message}`);
      const res = (data ?? {}) as { outcome?: string; row?: PlaceCreateRow };
      if ((res.outcome === "inserted" || res.outcome === "reused") && res.row) {
        return { outcome: res.outcome, row: res.row };
      }
      return { outcome: "too_many" };
    },
    async ipTake(ipKey, limit) {
      const { data, error } = await admin.rpc("place_create_ip_take", { p_ip: ipKey, p_limit: limit });
      if (error) throw new Error(`place_create_ip_take: ${error.message}`);
      return readOutcome(data).ok;
    },
    async hourStatuses(sinceIso, livemode) {
      const { data, error } = await admin
        .from(TABLE)
        .select("status")
        .eq("livemode", livemode)
        .gte("created_at", sinceIso)
        .limit(5000);
      if (error) throw new Error(`place_create_hour: ${error.message}`);
      return ((data ?? []) as Array<{ status: PlaceCreateStatus }>).map((r) => r.status);
    },
  };
}

// ── The place side ───────────────────────────────────────────────────────

export type FoundPlace = { id: string; slug: string; creation_payment_id: string | null };

/** What the create needs from the catalog; stubbed in tests. */
export type PlaceDeps = {
  /** The place that owns this google_place_id, with the payment that made it. */
  findPlace(googlePlaceId: string): Promise<FoundPlace | null>;
  /** The shared create core, stamping `creation_payment_id`. */
  createPlace(googlePlaceId: string, rowId: string): Promise<CreatePlaceOutcome>;
  /** id → slug, for the return screen. */
  placeSlug(placeId: string): Promise<string | null>;
};

export function supabasePlaceDeps(admin: SupabaseClient): PlaceDeps {
  return {
    async findPlace(googlePlaceId) {
      const found = await findPlaceByGooglePlaceId(admin, googlePlaceId);
      if (!found) return null;
      const { data: entity, error: entErr } = await admin
        .from("places")
        .select("creation_payment_id")
        .eq("id", found.id)
        .maybeSingle();
      if (entErr) throw new Error(`places lookup failed: ${entErr.message}`);
      const paid = (entity as { creation_payment_id?: string | null } | null)?.creation_payment_id ?? null;
      return { id: found.id, slug: found.slug, creation_payment_id: paid };
    },
    async createPlace(googlePlaceId, rowId) {
      // The verdict runs again here (F8): the create core applies Creation's
      // minimum Google reviews, Atlas's category and Discovery's floors.
      const config = await loadEnrichmentConfig(admin);
      return await createMinimalPlace({
        admin,
        callerName: "place-create-payment",
        googlePlaceId,
        minGoogleReviews: config.enrichConsumerMinGoogleReviews,
        creationPaymentId: rowId,
      });
    },
    async placeSlug(placeId) {
      const { data, error } = await admin.from("places").select("slug").eq("id", placeId).maybeSingle();
      if (error) throw new Error(`places slug: ${error.message}`);
      return (data as { slug?: string } | null)?.slug ?? null;
    },
  };
}

// ── Checkout ─────────────────────────────────────────────────────────────

/** Where Stripe sends the guest back: `?place_create=<row>` (and `&cancel=1`). */
export function returnUrls(returnUrl: string, rowId: string): { success: string; cancel: string } {
  const sep = returnUrl.includes("?") ? "&" : "?";
  const success = `${returnUrl}${sep}place_create=${encodeURIComponent(rowId)}`;
  return { success, cancel: `${success}&cancel=1` };
}

/** Stripe's line, in the guest's words: "Add {name} to Mesita". */
export function checkoutLineName(name: string | null): string {
  const n = (name ?? "").trim();
  return (n ? `Add ${n} to Mesita` : "Add a place to Mesita").slice(0, 250);
}

/** The session's own expiry, fixed by the row so a retried create with the
 *  same idempotency key sends the same parameters. */
export function sessionExpiresSec(row: Pick<PlaceCreateRow, "created_at">): number {
  return Math.floor(Date.parse(row.created_at) / 1000) + CHECKOUT_TTL_SEC;
}

export const checkoutKey = (rowId: string) => `place-create-checkout-${rowId}`;
export const refundKey = (rowId: string) => `place-create-refund-${rowId}`;

/** The line's picture on Stripe's page (Pato, 2026-11-29, MESITA-5203: "add
 *  a color or image or something"): Mesita's app icon, a PNG mesita.ai
 *  serves. Not the place's Google photo: Google wants its author shown next
 *  to it, and Stripe's line has no room for that. */
export const PLACE_CREATE_CHECKOUT_IMAGE = "https://mesita.ai/apple-icon";

export function placeCreateCheckoutParams(args: {
  customer: string;
  row: PlaceCreateRow;
  returnUrl: string;
}): Record<string, unknown> {
  const { row } = args;
  const urls = returnUrls(args.returnUrl, row.id);
  const metadata = {
    mesita_kind: "place_create",
    row_id: row.id,
    consumer_id: row.consumer_id,
    google_place_id: row.google_place_id,
  };
  return {
    mode: "payment",
    payment_method_types: ["card"],
    customer: args.customer,
    client_reference_id: row.id,
    success_url: urls.success,
    cancel_url: urls.cancel,
    expires_at: sessionExpiresSec(row),
    metadata,
    line_items: [{
      quantity: 1,
      price_data: {
        currency: PLACE_CREATE_CURRENCY,
        unit_amount: toStripeAmount(row.amount_cents, PLACE_CREATE_CURRENCY),
        product_data: { name: checkoutLineName(row.name), images: [PLACE_CREATE_CHECKOUT_IMAGE] },
      },
    }],
    payment_intent_data: { metadata },
  };
}

export type SessionRead =
  | { kind: "paid"; paymentIntent: string | null; charge: string | null }
  /** Stripe still takes payment (`open`) or completed without payment (M1). */
  | { kind: "pending"; open: boolean; url: string | null }
  | { kind: "expired" }
  | { kind: "mismatch"; why: string };

/** What a session says about THIS row. Security: nothing is trusted unless
 *  the session is the row's own (id, metadata.row_id, guest) and charges the
 *  row's amount, currency and mode. Paid only on `payment_status = paid`. */
export function classifyPlaceCreateSession(session: Record<string, unknown>, row: PlaceCreateRow): SessionRead {
  const meta = (session.metadata ?? {}) as Record<string, string>;
  if (row.checkout_session_id && session.id !== row.checkout_session_id) return { kind: "mismatch", why: "session_id" };
  if (meta.row_id !== row.id) return { kind: "mismatch", why: "row_id" };
  if (meta.consumer_id !== row.consumer_id) return { kind: "mismatch", why: "consumer" };
  if (session.amount_total !== toStripeAmount(row.amount_cents, row.currency)) return { kind: "mismatch", why: "amount" };
  if (String(session.currency ?? "").toLowerCase() !== row.currency) return { kind: "mismatch", why: "currency" };
  if (session.livemode !== row.livemode) return { kind: "mismatch", why: "livemode" };
  if (session.payment_status === "paid") {
    const pi = session.payment_intent;
    let paymentIntent: string | null = null;
    let charge: string | null = null;
    if (typeof pi === "string") paymentIntent = pi;
    else if (pi && typeof pi === "object") {
      const o = pi as { id?: unknown; latest_charge?: unknown };
      paymentIntent = typeof o.id === "string" ? o.id : null;
      const lc = o.latest_charge;
      charge = typeof lc === "string" ? lc : lc && typeof lc === "object" ? String((lc as { id?: unknown }).id ?? "") || null : null;
    }
    return { kind: "paid", paymentIntent, charge };
  }
  if (session.status === "expired") return { kind: "expired" };
  return {
    kind: "pending",
    open: session.status === "open",
    url: typeof session.url === "string" ? session.url : null,
  };
}

export async function readPlaceCreateSession(stripe: StripeCall, row: PlaceCreateRow): Promise<SessionRead> {
  const id = row.checkout_session_id;
  if (!id) return { kind: "mismatch", why: "no_session" };
  const session = await stripe("GET", `checkout/sessions/${encodeURIComponent(id)}`, { expand: ["payment_intent"] });
  return classifyPlaceCreateSession(session, row);
}

// ── Transitions (one conditional UPDATE each) ────────────────────────────

const nowIso = () => new Date().toISOString();

export function markPaid(db: PlaceCreateDb, row: PlaceCreateRow, paid: { paymentIntent: string | null; charge: string | null }) {
  return db.move(row.id, { status: "open" }, {
    status: "paid",
    payment_intent_id: paid.paymentIntent,
    stripe_charge_id: paid.charge,
    paid_at: nowIso(),
  });
}

export function expireOpen(db: PlaceCreateDb, row: PlaceCreateRow) {
  return db.move(row.id, { status: "open" }, { status: "expired" });
}

/** paid → creating: the ONE create claim shared by the return EF and the cron. */
export function claimCreate(db: PlaceCreateDb, row: PlaceCreateRow) {
  return db.move(row.id, { status: "paid" }, { status: "creating", claimed_at: nowIso() });
}

/** A `creating` row whose runner died: re-claimed once per stale window, the
 *  dead run counted as an attempt (F9). */
export function reclaimStuck(db: PlaceCreateDb, row: PlaceCreateRow, nowMs: number) {
  return db.move(
    row.id,
    {
      status: "creating",
      create_attempts: row.create_attempts,
      claimed_before: new Date(nowMs - STUCK_CREATE_MS).toISOString(),
    },
    { claimed_at: new Date(nowMs).toISOString(), create_attempts: row.create_attempts + 1 },
  );
}

function finishCreated(db: PlaceCreateDb, row: PlaceCreateRow, placeId: string) {
  return db.move(row.id, { status: "creating" }, { status: "created", place_id: placeId });
}

function toRefundPending(
  db: PlaceCreateDb,
  row: PlaceCreateRow,
  reason: RefundReason,
  extra: Partial<PlaceCreateRow> = {},
) {
  return db.move(row.id, { status: "creating", create_attempts: row.create_attempts }, {
    status: "refund_pending",
    refund_reason: reason,
    ...extra,
  });
}

// ── Settling an open row against Stripe ──────────────────────────────────

/** Reads an open row's session and moves it: paid → paid, expired → expired,
 *  a session-less row past 10 min → expired. Answers the row after. */
export async function settleOpen(
  db: PlaceCreateDb,
  stripe: StripeCall,
  row: PlaceCreateRow,
  nowMs: number,
): Promise<PlaceCreateRow> {
  if (row.status !== "open") return row;
  if (!row.checkout_session_id) {
    if (nowMs - Date.parse(row.created_at) > SESSIONLESS_MS) {
      const moved = await expireOpen(db, row);
      if (moved) logEvent("expired", { row_id: row.id, why: "no_session" });
      return moved ?? (await db.get(row.id)) ?? row;
    }
    return row;
  }
  const read = await readPlaceCreateSession(stripe, row);
  if (read.kind === "mismatch") {
    logEvent("session_mismatch", { row_id: row.id, session_id: row.checkout_session_id, why: read.why }, "error");
    return row;
  }
  if (read.kind === "paid") {
    const moved = await markPaid(db, row, read);
    if (moved) logEvent("paid", { row_id: row.id, payment_intent: read.paymentIntent });
    return moved ?? (await db.get(row.id)) ?? row;
  }
  if (read.kind === "expired") {
    const moved = await expireOpen(db, row);
    if (moved) logEvent("expired", { row_id: row.id, why: "stripe_expired" });
    return moved ?? (await db.get(row.id)) ?? row;
  }
  // Pending: open, or complete-but-unpaid (stays open, never expired on time
  // alone, M1). Stripe expires an open session itself at expires_at.
  return row;
}

/** Checkout's cancel return: expire the session at Stripe and the row; if
 *  the session completed meanwhile, the row moves to paid instead (F12). */
export async function cancelOpen(
  db: PlaceCreateDb,
  stripe: StripeCall,
  row: PlaceCreateRow,
  nowMs: number,
): Promise<PlaceCreateRow> {
  if (row.status !== "open") return row;
  if (!row.checkout_session_id) {
    return (await expireOpen(db, row)) ?? (await db.get(row.id)) ?? row;
  }
  try {
    await stripe("POST", `checkout/sessions/${encodeURIComponent(row.checkout_session_id)}/expire`);
  } catch (err) {
    // Already complete or already expired: Stripe's own word decides.
    logEvent("cancel_expire_refused", { row_id: row.id, error: String(err) });
    return await settleOpen(db, stripe, row, nowMs);
  }
  const moved = await expireOpen(db, row);
  if (moved) logEvent("expired", { row_id: row.id, why: "cancel" });
  return moved ?? (await db.get(row.id)) ?? row;
}

// ── The create after payment ─────────────────────────────────────────────

/** A create outcome that may pass on a retry (Google 5xx/timeout, a DB
 *  hiccup, a slug race) vs a final one (the verdict, a dead listing). */
export function isTemporaryCreateFailure(outcome: CreatePlaceOutcome): boolean {
  if (outcome.ok) return false;
  const { status } = outcome;
  if (status >= 500 || status === 429 || status === 408) return true;
  return status === 409 && outcome.body.code === "slug_already_taken";
}

/** Runs the create for a row this runner holds in `creating`, and refunds
 *  when it cannot happen. Answers the row after. */
export async function runCreate(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
): Promise<PlaceCreateRow> {
  if (row.status !== "creating") return row;
  const started = Date.now();

  // A place already there: ours (a retried create, F1) or someone else's.
  const already = async (found: FoundPlace | null): Promise<PlaceCreateRow | null> => {
    if (!found) return null;
    if (found.creation_payment_id === row.id) {
      const done = await finishCreated(db, row, found.id);
      if (done) logEvent("created", { row_id: row.id, place_id: found.id, via: "found_own" });
      return done ?? (await db.get(row.id)) ?? row;
    }
    const pending = await toRefundPending(db, row, "already_exists", { place_id: found.id });
    if (!pending) return (await db.get(row.id)) ?? row;
    logEvent("refund_pending", { row_id: row.id, reason: "already_exists", place_id: found.id });
    return await refundRow(db, stripe, pending);
  };

  let outcome: CreatePlaceOutcome;
  try {
    const found = await already(await places.findPlace(row.google_place_id));
    if (found) return found;
    outcome = await places.createPlace(row.google_place_id, row.id);
  } catch (err) {
    outcome = { ok: false, status: 503, body: { ok: false, error: String(err) } };
  }

  if (outcome.ok) {
    const done = await finishCreated(db, row, outcome.place.id);
    logEvent("created", { row_id: row.id, place_id: outcome.place.id, ms: Date.now() - started });
    return done ?? (await db.get(row.id)) ?? row;
  }

  // Lost the unique-index race (H3): whose place is it?
  if (existingFromDuplicate(outcome)) {
    try {
      const found = await already(await places.findPlace(row.google_place_id));
      if (found) return found;
    } catch (err) {
      outcome = { ok: false, status: 503, body: { ok: false, error: String(err) } };
    }
  }

  if (isTemporaryCreateFailure(outcome) || existingFromDuplicate(outcome)) {
    const attempts = row.create_attempts + 1;
    if (attempts < CREATE_ATTEMPTS_MAX) {
      const back = await db.move(row.id, { status: "creating", create_attempts: row.create_attempts }, {
        status: "paid",
        create_attempts: attempts,
      });
      logEvent("create_retry", { row_id: row.id, attempts, status: outcome.status, code: outcome.body.code ?? null });
      return back ?? (await db.get(row.id)) ?? row;
    }
    const pending = await toRefundPending(db, row, "create_failed", { create_attempts: attempts });
    if (!pending) return (await db.get(row.id)) ?? row;
    logEvent("refund_pending", { row_id: row.id, reason: "create_failed", attempts, status: outcome.status });
    return await refundRow(db, stripe, pending);
  }

  // Final: the verdict (422) or any other refusal refunds at once.
  const reason: RefundReason = outcome.status === 422 ? "verdict_failed" : "create_failed";
  const pending = await toRefundPending(db, row, reason);
  if (!pending) return (await db.get(row.id)) ?? row;
  logEvent("refund_pending", { row_id: row.id, reason, status: outcome.status, code: outcome.body.code ?? null });
  return await refundRow(db, stripe, pending);
}

/** paid → creating → the create. Null claim = someone else holds it. */
export async function claimAndCreate(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
): Promise<PlaceCreateRow> {
  const claimed = await claimCreate(db, row);
  if (!claimed) return (await db.get(row.id)) ?? row;
  return await runCreate(db, stripe, places, claimed);
}

// ── Refunds ──────────────────────────────────────────────────────────────

/** A Stripe failure worth retrying: rate limits, 5xx, the network. */
export function isTemporaryStripeError(err: unknown): boolean {
  if (!(err instanceof StripeError)) return true;
  return err.httpStatus >= 500 || err.httpStatus === 429 || err.type === "api_error" ||
    err.code === "lock_timeout" || err.code === "rate_limit";
}

/** Refunds a refund_pending row in full, once (Stripe idempotency key per
 *  row). `charge_already_refunded` → refunded; a disputed charge → disputed;
 *  any other failure stays refund_pending with the count, retried every pass. */
export async function refundRow(db: PlaceCreateDb, stripe: StripeCall, row: PlaceCreateRow): Promise<PlaceCreateRow> {
  if (row.status !== "refund_pending") return row;
  const failed = async (error: string, temporary: boolean): Promise<PlaceCreateRow> => {
    const count = row.refund_attempts + 1;
    const moved = await db.move(row.id, { status: "refund_pending", refund_attempts: row.refund_attempts }, {
      refund_attempts: count,
    });
    if (count >= REFUND_ALERT_AT) {
      logEvent("refund_failed", { row_id: row.id, refund_attempts: count, temporary, error }, "error");
    } else {
      logEvent("refund_retry", { row_id: row.id, refund_attempts: count, temporary, error });
    }
    return moved ?? (await db.get(row.id)) ?? row;
  };
  if (!row.payment_intent_id && !row.stripe_charge_id) return await failed("no_payment_intent", false);
  try {
    const refund = await stripe(
      "POST",
      "refunds",
      {
        ...(row.payment_intent_id ? { payment_intent: row.payment_intent_id } : { charge: row.stripe_charge_id }),
        metadata: { mesita_kind: "place_create", row_id: row.id, reason: row.refund_reason ?? "" },
      },
      { idempotencyKey: refundKey(row.id) },
    );
    const done = await db.move(row.id, { status: "refund_pending" }, {
      status: "refunded",
      stripe_refund_id: typeof refund.id === "string" ? refund.id : null,
      refunded_at: nowIso(),
    });
    if (done) logEvent("refunded", { row_id: row.id, refund_id: refund.id ?? null, reason: row.refund_reason });
    return done ?? (await db.get(row.id)) ?? row;
  } catch (err) {
    if (err instanceof StripeError && err.code === "charge_already_refunded") {
      const done = await db.move(row.id, { status: "refund_pending" }, { status: "refunded", refunded_at: nowIso() });
      if (done) logEvent("refunded", { row_id: row.id, via: "already_refunded" });
      return done ?? (await db.get(row.id)) ?? row;
    }
    if (err instanceof StripeError && err.code === "charge_disputed") {
      const done = await db.move(row.id, { status: "refund_pending" }, { status: "disputed" });
      if (done) logEvent("disputed", { row_id: row.id }, "error");
      return done ?? (await db.get(row.id)) ?? row;
    }
    return await failed(String(err), isTemporaryStripeError(err));
  }
}

// ── What Stripe says after the sale (MESITA-5672) ────────────────────────

/** The row a PaymentIntent paid. */
export async function placeCreateByPaymentIntent(admin: SupabaseClient, paymentIntent: string): Promise<PlaceCreateRow | null> {
  const { data, error } = await admin.from(TABLE).select(ROW_COLUMNS).eq("payment_intent_id", paymentIntent).limit(1);
  if (error) throw new Error(`place_create_by_pi: ${error.message}`);
  return ((data ?? []) as PlaceCreateRow[])[0] ?? null;
}

/** The statuses a refund or a dispute made in Stripe may stamp over. open
 *  and creating are a runner's (the caller retries once it let go);
 *  refund_pending is refundRow's own refund on its way, though a dispute
 *  ends it; a dispute also lands on a refunded row. */
export const PLACE_CREATE_STAMP_FROM: Record<"refunded" | "disputed", readonly PlaceCreateStatus[]> = {
  refunded: ["paid", "created"],
  disputed: ["paid", "created", "refund_pending", "refunded"],
};

/** `row.status` → refunded | disputed, one conditional UPDATE; null when the
 *  row had moved. A paid row stamped here is never created; a created
 *  place stays. */
export function stampFromStripe(db: PlaceCreateDb, row: PlaceCreateRow, to: "refunded" | "disputed") {
  const patch: Partial<PlaceCreateRow> = to === "refunded"
    ? { status: "refunded", refund_reason: row.refund_reason ?? REFUNDED_IN_STRIPE, refunded_at: nowIso() }
    : { status: "disputed" };
  return db.move(row.id, { status: row.status }, patch);
}

// ── One step for a row (the return poll) ─────────────────────────────────

/** Advances a row as far as it goes without waiting on a create: open →
 *  paid (Stripe), paid → creating with the create handed to `background`
 *  (H2), refund_pending → one refund try. Rows of the other Stripe mode are
 *  never touched (C2). */
export async function advanceForPoll(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
  opts: { livemode: boolean; nowMs: number; cancel?: boolean; background: (p: Promise<unknown>) => void },
): Promise<PlaceCreateRow> {
  if (row.livemode !== opts.livemode) return row;
  let cur = row;
  if (cur.status === "open") {
    cur = opts.cancel ? await cancelOpen(db, stripe, cur, opts.nowMs) : await settleOpen(db, stripe, cur, opts.nowMs);
  }
  if (cur.status === "paid") {
    const claimed = await claimCreate(db, cur);
    if (claimed) {
      opts.background(runCreate(db, stripe, places, claimed));
      return claimed;
    }
    return (await db.get(cur.id)) ?? cur;
  }
  if (cur.status === "refund_pending") opts.background(refundRow(db, stripe, cur));
  return cur;
}

// ── The sweep (cron) ─────────────────────────────────────────────────────

export type SweepCounts = {
  open: number;
  paid: number;
  created: number;
  reclaimed: number;
  refunded: number;
  failed: number;
};

export async function sweepPlaceCreates(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  opts: { livemode: boolean; nowMs: number; limit: number; createLimit: number },
): Promise<SweepCounts> {
  const counts: SweepCounts = { open: 0, paid: 0, created: 0, reclaimed: 0, refunded: 0, failed: 0 };
  const { livemode, nowMs, limit } = opts;
  let creates = 0;
  const create = async (row: PlaceCreateRow, run: () => Promise<PlaceCreateRow>) => {
    if (creates >= opts.createLimit) return;
    creates++;
    const after = await run();
    if (after.status === "created") counts.created++;
    if (after.status === "refunded") counts.refunded++;
    void row;
  };

  // 1. Open rows: ask Stripe.
  for (const row of await db.due("open", livemode, limit)) {
    try {
      const after = await settleOpen(db, stripe, row, nowMs);
      if (after.status !== "open") counts.open++;
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { row_id: row.id, step: "open", error: String(err) }, "error");
    }
  }
  // 2. Paid rows: claim and create.
  for (const row of await db.due("paid", livemode, limit)) {
    try {
      counts.paid++;
      await create(row, () => claimAndCreate(db, stripe, places, row));
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { row_id: row.id, step: "paid", error: String(err) }, "error");
    }
  }
  // 3. Creating rows whose runner died.
  const stale = new Date(nowMs - STUCK_CREATE_MS).toISOString();
  for (const row of await db.due("creating", livemode, limit, stale)) {
    try {
      const claimed = await reclaimStuck(db, row, nowMs);
      if (!claimed) continue;
      counts.reclaimed++;
      logEvent("reclaimed", { row_id: row.id, create_attempts: claimed.create_attempts });
      await create(row, () => runCreate(db, stripe, places, claimed));
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { row_id: row.id, step: "creating", error: String(err) }, "error");
    }
  }
  // 4. Refunds owed.
  for (const row of await db.due("refund_pending", livemode, limit)) {
    try {
      if ((await refundRow(db, stripe, row)).status === "refunded") counts.refunded++;
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { row_id: row.id, step: "refund", error: String(err) }, "error");
    }
  }
  // 5. The hour's line: how many Checkouts started, paid and ran out.
  try {
    const statuses = await db.hourStatuses(new Date(nowMs - 3_600_000).toISOString(), livemode);
    const started = statuses.length;
    const expired = statuses.filter((s) => s === "expired").length;
    const paid = statuses.filter((s) => s !== "open" && s !== "expired").length;
    logEvent("hour", {
      livemode,
      started,
      paid,
      expired,
      unpaid_rate: started > 0 ? Math.round((expired / started) * 1000) / 1000 : 0,
    });
  } catch (err) {
    logEvent("hour_failed", { error: String(err) }, "error");
  }
  return counts;
}

// ── What the guest reads ─────────────────────────────────────────────────

export type PlaceCreateView = {
  ok: true;
  status: PlaceCreateStatus;
  amount_cents: number;
  currency: "usd";
  name: string | null;
  place: { id: string; slug: string } | null;
};

export async function viewOf(places: PlaceDeps, row: PlaceCreateRow): Promise<PlaceCreateView> {
  let place: { id: string; slug: string } | null = null;
  if (row.place_id) {
    const slug = await places.placeSlug(row.place_id);
    if (slug) place = { id: row.place_id, slug };
  }
  return {
    ok: true,
    status: row.status,
    amount_cents: row.amount_cents,
    currency: "usd",
    name: row.name,
    place,
  };
}

// ── Starting a paid add ──────────────────────────────────────────────────

export type StartAnswer =
  | { status: number; body: Record<string, unknown> };

export type StartDeps = {
  db: PlaceCreateDb;
  places: Pick<PlaceDeps, "findPlace">;
  /** null when Stripe has no key for this mode. */
  stripe: StripeCall | null;
  livemode: boolean;
  ensureCustomer: () => Promise<string>;
  /** One slot of the account's daily add limit (create-quota.ts). */
  takeAddSlot: () => Promise<LimitTake>;
  config: {
    createOnOpen: boolean;
    paid: boolean;
    priceCents: number;
    startsPerIpHour: number;
  };
  ipKey: string;
  nowMs: number;
};

export type StartInput = { consumerId: string; googlePlaceId: string; name: string | null; returnUrl: string };

const refuse = (code: string, error: string, status = 200): StartAnswer => ({ status, body: { ok: false, code, error } });
const STRIPE_DOWN = "Payments are not available right now.";

/** consumer-place-create-start, past auth and parsing. */
export async function startPlaceCreate(deps: StartDeps, input: StartInput): Promise<StartAnswer> {
  const { db, config } = deps;
  if (!config.createOnOpen) return refuse("create_off", "Adding places to Mesita is off right now.");

  // F4: a place Mesita holds opens, no Checkout and no row.
  const found = await deps.places.findPlace(input.googlePlaceId);
  if (found) return { status: 200, body: { ok: true, exists: true, place: { id: found.id, slug: found.slug } } };
  if (!config.paid) return refuse("free_mode", "Adding this place is free right now.");

  // Ten starts per hour per address, across accounts (CEO voice fix).
  if (!(await db.ipTake(deps.ipKey, config.startsPerIpHour))) {
    logEvent("slow_down", { consumer_id: input.consumerId });
    return refuse("slow_down", "Too many tries. Try again in an hour.");
  }
  const stripe = deps.stripe;
  if (!stripe) return refuse("stripe_unavailable", STRIPE_DOWN, 503);

  const openArgs = {
    consumerId: input.consumerId,
    googlePlaceId: input.googlePlaceId,
    name: input.name,
    amountCents: config.priceCents,
    livemode: deps.livemode,
  };
  let opened = await db.open(openArgs);
  // A reused row is kept only while its own Checkout still takes payment.
  for (let pass = 0; pass < 2 && opened.outcome === "reused"; pass++) {
    const row = opened.row;
    const reuse = await reuseOpen(deps, stripe, row, input);
    if (reuse) return reuse;
    opened = await db.open(openArgs);
  }
  if (opened.outcome === "too_many") {
    return refuse("too_many_open", "You have 3 adds waiting for payment. Finish or cancel one first.");
  }
  if (opened.outcome === "reused") return refuse("stripe_unavailable", STRIPE_DOWN, 503);

  // The daily add limit, once per fresh row (a second tap on the same open
  // add reuses its row above and takes nothing), before Stripe is asked. A
  // refused or failed take closes the fresh row: no row stays open, no
  // Checkout exists.
  const take = await deps.takeAddSlot();
  if (take.status !== "allowed") {
    try {
      await db.move(opened.row.id, { status: "open", checkout_session_id: null }, { status: "expired" });
    } catch (err) {
      logEvent("expire_row_failed", { row_id: opened.row.id, error: String(err) }, "error");
    }
    if (take.status === "refused") {
      logEvent("daily_limit", { consumer_id: input.consumerId, retry_at: take.retryAt });
      return { status: 200, body: { ok: false, ...DAILY_ADD_REFUSAL, retry_at: take.retryAt } };
    }
    logEvent("daily_limit_failed", { consumer_id: input.consumerId, error: take.error }, "error");
    return refuse("limit_unavailable", "Couldn't start this payment. Try again.", 503);
  }
  return await openCheckout(deps, stripe, opened.row, input);
}

/** A second start for a place with an open row: its own session if Stripe
 *  still takes it, the return screen if it was paid meanwhile, or null after
 *  expiring it (the caller opens a fresh row). M4: the row's own amount. */
async function reuseOpen(
  deps: StartDeps,
  stripe: StripeCall,
  row: PlaceCreateRow,
  input: StartInput,
): Promise<StartAnswer | null> {
  const back = returnUrls(input.returnUrl, row.id).success;
  const ok = (url: string): StartAnswer => ({
    status: 200,
    body: { ok: true, url, row_id: row.id, amount_cents: row.amount_cents, currency: "usd" },
  });
  if (!row.checkout_session_id) {
    // Another start is opening this row's Checkout right now: the same
    // idempotency key and parameters give back the same session.
    if (deps.nowMs - Date.parse(row.created_at) < 60_000) return await openCheckout(deps, stripe, row, input);
    await expireOpen(deps.db, row);
    return null;
  }
  const read = await readPlaceCreateSession(stripe, row);
  if (read.kind === "pending" && read.open && read.url) return ok(read.url);
  if (read.kind === "paid") {
    await markPaid(deps.db, row, read);
    return ok(back);
  }
  if (read.kind === "pending") return ok(back); // complete, payment settling (M1)
  if (read.kind === "mismatch") {
    logEvent("session_mismatch", { row_id: row.id, why: read.why }, "error");
    return ok(back);
  }
  await expireOpen(deps.db, row);
  return null;
}

async function openCheckout(
  deps: StartDeps,
  stripe: StripeCall,
  row: PlaceCreateRow,
  input: StartInput,
): Promise<StartAnswer> {
  let sessionId = "";
  try {
    const customer = await deps.ensureCustomer();
    const session = await stripe(
      "POST",
      "checkout/sessions",
      placeCreateCheckoutParams({ customer, row, returnUrl: input.returnUrl }),
      { idempotencyKey: checkoutKey(row.id) },
    );
    sessionId = String(session.id ?? "");
    const url = typeof session.url === "string" ? session.url : "";
    if (!sessionId || !url) throw new Error("checkout: no id or url");
    if (row.checkout_session_id === sessionId) {
      return { status: 200, body: { ok: true, url, row_id: row.id, amount_cents: row.amount_cents, currency: "usd" } };
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const set = await deps.db.move(row.id, { status: "open", checkout_session_id: null }, {
          checkout_session_id: sessionId,
          expires_at: new Date(sessionExpiresSec(row) * 1000).toISOString(),
        });
        const now = set ?? (await deps.db.get(row.id));
        if (now && now.status === "open" && now.checkout_session_id === sessionId) {
          if (set) logEvent("started", { row_id: row.id, amount_cents: row.amount_cents, livemode: row.livemode });
          return {
            status: 200,
            body: { ok: true, url, row_id: row.id, amount_cents: row.amount_cents, currency: "usd" },
          };
        }
        if (now && now.status === "open" && now.checkout_session_id) {
          // A concurrent start stored its own session first: that one is the
          // row's; ours is closed below and the guest gets the row's.
          const theirs = await readPlaceCreateSession(stripe, now);
          try {
            await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
          } catch (err) {
            logEvent("expire_failed", { row_id: row.id, session_id: sessionId, error: String(err) }, "error");
          }
          const theirUrl = theirs.kind === "pending" && theirs.open && theirs.url
            ? theirs.url
            : returnUrls(input.returnUrl, row.id).success;
          return {
            status: 200,
            body: { ok: true, url: theirUrl, row_id: row.id, amount_cents: now.amount_cents, currency: "usd" },
          };
        }
        break;
      } catch (err) {
        logEvent("session_write_failed", { row_id: row.id, attempt: attempt + 1, error: String(err) }, "error");
      }
    }
    // Nobody can settle a session the row doesn't name: close it.
    try {
      await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
    } catch (err) {
      logEvent("expire_failed", { row_id: row.id, session_id: sessionId, error: String(err) }, "error");
    }
  } catch (err) {
    logEvent("checkout_failed", { row_id: row.id, error: String(err) }, "error");
  }
  try {
    // Only a row no session was stored on: a concurrent start's live
    // Checkout on the same row is left alone.
    await deps.db.move(row.id, { status: "open", checkout_session_id: null }, { status: "expired" });
  } catch (err) {
    logEvent("expire_row_failed", { row_id: row.id, error: String(err) }, "error");
  }
  return refuse("stripe_unavailable", "Couldn't open checkout. Try again.", 503);
}

// ── The free create's door (C1) ──────────────────────────────────────────

/** consumer-place-create's answer for a NEW google_place_id while
 *  Creation charges: 402 with the price, nothing spent; null when free. */
export function paymentRequired(config: { paid: boolean; priceCents: number }): StartAnswer | null {
  if (!config.paid) return null;
  return {
    status: 402,
    body: {
      ok: false,
      code: "payment_required",
      error: "Adding a place to Mesita is paid.",
      price_cents: config.priceCents,
      currency: PLACE_CREATE_CURRENCY,
    },
  };
}

// ── The caller's address ─────────────────────────────────────────────────

/** The client address as the platform's edge saw it (charge.ts probed this
 *  live, MESITA-3535: cf-connecting-ip, then x-real-ip; x-forwarded-for is
 *  whatever the client wrote, so it is never read). */
export function clientIp(headers: Headers): string {
  return headers.get("cf-connecting-ip")?.trim() || headers.get("x-real-ip")?.trim() || "unknown";
}

/** A keyed hash of the address, so place_create_ip_hits never holds it in clear. */
export async function ipKeyOf(serviceKey: string, ip: string): Promise<string> {
  const keyBytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`place-create-ip:${serviceKey}`)),
  );
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(ip)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}
