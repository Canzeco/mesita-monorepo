// The paid add's row moves (MESITA-5180, MESITA-7025 split them out of
// place-create-payment.ts): one conditional UPDATE each, the open row settled
// against Stripe, and the create after payment.

import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { type CreatePlaceOutcome, existingFromDuplicate, PLACE_NOT_LISTED_CODE } from "./create-place.ts";
import { isPlaceOpenable } from "./place-state.ts";
import {
  CREATE_ATTEMPTS_MAX,
  type FoundPlace,
  logEvent,
  MISMATCH_GRACE_MS,
  nowIso,
  type PlaceCreateDb,
  type PlaceCreateRow,
  type PlaceDeps,
  type RefundReason,
  SESSIONLESS_MS,
  stepCommission,
  STUCK_CREATE_MS,
} from "./place-create-row.ts";
import { readPlaceCreateSession } from "./place-create-session.ts";
import { createdThenCommission } from "./place-create-plan.ts";
import { refundRow } from "./place-create-refunds.ts";

// ── Transitions (one conditional UPDATE each) ────────────────────────────

export function markPaid(
  db: PlaceCreateDb,
  row: PlaceCreateRow,
  paid: { paymentIntent: string | null; charge: string | null; subscription?: string | null },
) {
  return db.move(row.id, { status: "open" }, {
    status: "paid",
    payment_intent_id: paid.paymentIntent,
    stripe_charge_id: paid.charge,
    paid_at: nowIso(),
    ...(paid.subscription ? { stripe_subscription_id: paid.subscription } : {}),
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

/** creating → created; a row with a plan starts owing it (plan_status pending). */
function finishCreated(db: PlaceCreateDb, row: PlaceCreateRow, placeId: string) {
  return db.move(row.id, { status: "creating" }, {
    status: "created",
    place_id: placeId,
    ...((row.plan_tier ?? 0) > 0 ? { plan_status: "pending" as const } : {}),
  });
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
    // A mismatched session that never completed cannot be paid once Stripe has
    // expired it: close the row after its expires_at plus a grace. A completed
    // or paid one keeps the row open for a person to look at (M1).
    const endsMs = row.expires_at ? Date.parse(row.expires_at) : NaN;
    if (!read.settled && Number.isFinite(endsMs) && nowMs > endsMs + MISMATCH_GRACE_MS) {
      const moved = await expireOpen(db, row);
      if (moved) logEvent("expired", { row_id: row.id, why: "session_mismatch" });
      return moved ?? (await db.get(row.id)) ?? row;
    }
    return row;
  }
  if (read.kind === "paid") {
    const moved = await markPaid(db, row, read);
    if (moved) logEvent("paid", { row_id: row.id, payment_intent: read.paymentIntent });
    await stepCommission(db, stripe, moved);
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
function isTemporaryCreateFailure(outcome: CreatePlaceOutcome): boolean {
  if (outcome.ok) return false;
  const { status } = outcome;
  if (status >= 500 || status === 429 || status === 408) return true;
  return status === 409 && outcome.body.code === "slug_already_taken";
}

/** The held place a duplicate or not-listed refusal names. */
function existingOf(outcome: CreatePlaceOutcome): { id: string; slug: string; state?: string } | null {
  if (!outcome.ok && outcome.body.code === PLACE_NOT_LISTED_CODE) {
    return (outcome.body.existing as { id: string; slug: string; state: string } | undefined) ?? null;
  }
  return existingFromDuplicate(outcome);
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
      return await createdThenCommission(db, stripe, places, done ?? (await db.get(row.id)) ?? row);
    }
    // A held place Mesita does not list (paused, archived) is not "already
    // there" for the payer: the refund says why (MESITA-6182).
    const reason: RefundReason = found.state === undefined || isPlaceOpenable(found.state) ? "already_exists" : "not_listed";
    const pending = await toRefundPending(db, row, reason, { place_id: found.id });
    if (!pending) return (await db.get(row.id)) ?? row;
    logEvent("refund_pending", { row_id: row.id, reason, place_id: found.id });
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
    return await createdThenCommission(db, stripe, places, done ?? (await db.get(row.id)) ?? row);
  }

  // Lost the unique-index race (H3), or Google answered a newer ID for this
  // one (MESITA-7107): whose place is it? The paid ID may not find it yet.
  const existing = existingOf(outcome);
  if (existing) {
    try {
      const found = await already(
        (await places.findPlace(row.google_place_id)) ??
          (existing.slug && places.paymentOf ? { ...existing, creation_payment_id: await places.paymentOf(existing.id) } : null),
      );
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
