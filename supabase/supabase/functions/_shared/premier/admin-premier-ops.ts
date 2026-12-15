// admin-premier-ops (MESITA-6465, pricing plan step 2, part 5 of 5): an
// operator's hand on a Premier subscription row. Super-admins only (the EF
// name is the ACL); every write goes through premier-subscriptions.ts, the
// one writer, and every action writes an admin_operator_events row (source
// admin-premier-ops, detail {action, row_id, before, after, note}).
//
//   list                 the place's rows, or the newest rows of every place
//   resync               read the subscription (and its latest invoice) back
//                        from Stripe and rewrite the row through
//                        premier_subscription_sync, exactly as a webhook
//                        event would (applySubscription). A reservation with
//                        no subscription is settled as the cron net settles
//                        it. Idempotent: run twice, the same row. The fix
//                        line of every webhook error code.
//   release_reservation  delete a stuck pending_checkout, pending_scheduled
//                        or unknown row after checking Stripe: a paid
//                        Checkout is refused (resync lands it); an open one
//                        is closed first.
//   set_tier_override    the tier a live row (active, past_due) grants until
//                        a date, or tier null to clear it. Never on a row
//                        that is not live: the mark still comes only from a
//                        paid plan.
//
// Docs: docs/premier/operator-actions.md.

import { json, readJson } from "../core/http.ts";
import { requireAdminRequest } from "../core/request.ts";
import { boostLivemode, boostStripeKey, type StripeCall, StripeError, stripeClient, stripeObjectId } from "../integrations/stripe/stripe.ts";
import { isUuid } from "../places/place-id.ts";
import { keyNotConfigured, missingStripeKeyVar } from "../pricing/stripe-catalog.ts";
import { type AdminOperatorEventInsert, recordAdminOperatorEvent } from "../places/admin-operator-events.ts";
import { adminOpsStore, type AdminOpsStore, EXPIRABLE_STATUSES, type SubscriptionRow } from "./premier-subscriptions.ts";
import { sessionOf, UNKNOWN_AFTER_MS } from "./subscription-events.ts";
import { applySubscription } from "./subscription-apply.ts";

export const SOURCE = "admin-premier-ops";
export const LIST_LIMIT = 50;
/** An override runs at most this long; the SQL refuses longer too. */
const OVERRIDE_MAX_DAYS = 366;

export type OpsDeps = {
  store: AdminOpsStore;
  /** Mesita's own Stripe in STRIPE_MODE's universe, or null with no key. */
  stripe: StripeCall | null;
  livemode: boolean;
  nowMs: number;
  actorId: string;
  audit: (rec: AdminOperatorEventInsert) => Promise<void>;
};

type Obj = Record<string, unknown>;

const ACTIONS = ["list", "resync", "release_reservation", "set_tier_override"] as const;
type Action = (typeof ACTIONS)[number];

function bad(error: string): Response {
  return json({ ok: false, code: "bad_request", error }, 400);
}

function notConfigured(): Response {
  return json(keyNotConfigured(missingStripeKeyVar()), 503);
}

function stripeFailed(err: unknown): Response {
  const code = err instanceof StripeError ? err.code : null;
  return json({ ok: false, code: "stripe_unavailable", stripe_code: code, error: `Stripe could not be read: ${err instanceof Error ? err.message : String(err)}` }, 502);
}

/** The row as the audit row and the answer name it: ids and state, never an
 *  email or card data. */
function snapshot(row: SubscriptionRow | null): Obj | null {
  if (!row) return null;
  return {
    status: row.status,
    tier: row.tier,
    stripe_subscription_id: row.stripe_subscription_id,
    stripe_checkout_session_id: row.stripe_checkout_session_id,
    current_period_end: row.current_period_end,
    cancel_at_period_end: row.cancel_at_period_end,
  };
}

function readNote(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, 500) : null;
}

/** The row an action names, or the Response that refuses it. */
async function rowFor(deps: OpsDeps, rowId: unknown): Promise<SubscriptionRow | Response> {
  if (!isUuid(rowId)) return bad("row_id must be a subscription row id");
  const row = await deps.store.byId(rowId);
  if (!row) return json({ ok: false, code: "not_found", error: "No Premier subscription row has that id." }, 404);
  if (row.livemode !== deps.livemode) {
    return json({ ok: false, code: "other_mode", error: `That row is ${row.livemode ? "live" : "test"} money; this Stripe key is ${deps.livemode ? "live" : "test"}.` }, 409);
  }
  return row;
}

// ── resync ─────────────────────────────────────────────────────────────────

/** Rewrites one row from what Stripe says now. The event id is fixed per row,
 *  so a duplicate refund it triggers is keyed the same on every run. */
async function resyncRow(deps: OpsDeps & { stripe: StripeCall }, row: SubscriptionRow): Promise<Obj> {
  const subDeps = { subs: deps.store, stripe: deps.stripe, livemode: deps.livemode, nowMs: deps.nowMs };
  const eventId = `admin-resync-${row.id}`;
  if (row.stripe_subscription_id) {
    const sub = await deps.stripe("GET", `subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`, { expand: ["latest_invoice"] });
    const answer = await applySubscription(subDeps, eventId, sub, { row });
    const invoice = (sub.latest_invoice && typeof sub.latest_invoice === "object") ? sub.latest_invoice as Obj : null;
    return {
      ...answer.body,
      stripe_status: sub.status ?? null,
      latest_invoice: invoice ? { id: stripeObjectId(invoice.id), status: invoice.status ?? null, amount_paid: invoice.amount_paid ?? null } : null,
    };
  }
  // A reservation: the Checkout decides, as the cron net reads it.
  const session = await sessionOf(subDeps, row);
  const subId = stripeObjectId(session?.subscription);
  if (session?.status === "complete" && subId) {
    const sub = await deps.stripe("GET", `subscriptions/${encodeURIComponent(subId)}`, { expand: ["latest_invoice"] });
    const answer = await applySubscription(subDeps, eventId, sub, { sessionId: stripeObjectId(session.id), row });
    return { ...answer.body, stripe_status: sub.status ?? null };
  }
  if (session?.status === "open") return { ok: true, outcome: "checkout_open", row_id: row.id };
  if (!session && Date.parse(row.created_at) > deps.nowMs - UNKNOWN_AFTER_MS) {
    // No Checkout yet and the start is younger than two minutes: its door may
    // still be creating it.
    return { ok: true, outcome: "too_new", row_id: row.id };
  }
  const released = EXPIRABLE_STATUSES.includes(row.status) && await deps.store.expire(row.id, stripeObjectId(session?.id) ?? row.stripe_checkout_session_id);
  return { ok: true, outcome: released ? "released" : "unchanged", row_id: row.id, session_status: session?.status ?? null };
}

async function resync(deps: OpsDeps, body: Obj): Promise<Response> {
  const row = await rowFor(deps, body.row_id);
  if (row instanceof Response) return row;
  if (!deps.stripe) return notConfigured();
  const note = readNote(body.note);
  let result: Obj;
  try {
    result = await resyncRow({ ...deps, stripe: deps.stripe }, row);
  } catch (err) {
    await deps.audit({ verb: "edit", outcome: "failed", placeId: row.place_id, actorUserId: deps.actorId, source: SOURCE, detail: { action: "resync", row_id: row.id, before: snapshot(row), error: String(err).slice(0, 300), note } });
    return stripeFailed(err);
  }
  const after = await deps.store.byId(row.id);
  await deps.audit({
    verb: "edit",
    outcome: "succeeded",
    placeId: row.place_id,
    actorUserId: deps.actorId,
    source: SOURCE,
    detail: { action: "resync", row_id: row.id, before: snapshot(row), after: snapshot(after), result: result.outcome ?? null, error_code: result.error_code ?? null, note },
  });
  return json({ ...result, ok: true, action: "resync", row_id: row.id, before: snapshot(row), after: snapshot(after) });
}

// ── release_reservation ────────────────────────────────────────────────────

async function release(deps: OpsDeps, body: Obj): Promise<Response> {
  const note = readNote(body.note);
  if (!note) return bad("Write a note saying why this reservation is released.");
  const row = await rowFor(deps, body.row_id);
  if (row instanceof Response) return row;
  if (!EXPIRABLE_STATUSES.includes(row.status)) {
    return json({ ok: false, code: "not_a_reservation", status: row.status, error: `This row is ${row.status}, not a reservation. Resync it instead.` }, 409);
  }
  if (!deps.stripe) return notConfigured();
  const subDeps = { subs: deps.store, stripe: deps.stripe, livemode: deps.livemode, nowMs: deps.nowMs };
  let sessionId: string | null;
  try {
    const session = await sessionOf(subDeps, row);
    if (session?.status === "complete") {
      return json({ ok: false, code: "checkout_paid", error: "This Checkout was paid. Resync the row to land it; do not release it." }, 409);
    }
    sessionId = stripeObjectId(session?.id) ?? row.stripe_checkout_session_id;
    if (session?.status === "open") {
      try {
        await deps.stripe("POST", `checkout/sessions/${encodeURIComponent(String(session.id))}/expire`);
      } catch (err) {
        // Paid in the last second, most likely: read it again before freeing.
        console.error("[admin-premier-ops] expire_failed", JSON.stringify({ row_id: row.id, error: String(err) }));
        return json({ ok: false, code: "checkout_paid", error: "Stripe would not close this Checkout; it may have just been paid. Resync the row." }, 409);
      }
    }
  } catch (err) {
    return stripeFailed(err);
  }
  const released = await deps.store.expire(row.id, sessionId);
  if (!released) {
    return json({ ok: false, code: "row_moved", error: "The row changed while Stripe was checked (paid or already released). Reload and look again." }, 409);
  }
  await deps.audit({
    verb: "edit",
    outcome: "succeeded",
    placeId: row.place_id,
    actorUserId: deps.actorId,
    source: SOURCE,
    detail: { action: "release_reservation", row_id: row.id, before: snapshot(row), after: null, session_id: sessionId, note },
  });
  return json({ ok: true, action: "release_reservation", row_id: row.id, released: true, before: snapshot(row), after: null });
}

// ── set_tier_override ──────────────────────────────────────────────────────

async function setOverride(deps: OpsDeps, body: Obj): Promise<Response> {
  const note = readNote(body.note);
  if (!note) return bad("Write a note saying why the tier is overridden.");
  if (!isUuid(body.row_id)) return bad("row_id must be a subscription row id");
  const tier = body.tier === null ? null : body.tier === 1 || body.tier === 2 ? body.tier : undefined;
  if (tier === undefined) return bad("tier must be 1 (Pro), 2 (Max), or null to clear the override");
  let until: string | null = null;
  if (tier !== null) {
    const ms = typeof body.until === "string" ? Date.parse(body.until) : NaN;
    if (!Number.isFinite(ms) || ms <= deps.nowMs || ms > deps.nowMs + OVERRIDE_MAX_DAYS * 86_400_000) {
      return bad(`until must be a date in the future, at most ${OVERRIDE_MAX_DAYS} days out`);
    }
    until = new Date(ms).toISOString();
  }
  const res = await deps.store.setOverride(body.row_id, tier, until, deps.actorId, note);
  switch (res.outcome) {
    case "set":
    case "cleared":
      return json({ ok: true, action: "set_tier_override", ...res });
    case "unknown_row":
      return json({ ok: false, code: "not_found", error: "No Premier subscription row has that id." }, 404);
    case "not_live":
      return json({ ok: false, code: "not_live", status: res.status, error: `Only an active or past_due subscription takes an override; this row is ${res.status}.` }, 409);
    default:
      return bad(`until must be a date in the future, at most ${OVERRIDE_MAX_DAYS} days out`);
  }
}

// ── The door's body ────────────────────────────────────────────────────────

export async function adminPremierOps(deps: OpsDeps, body: Obj): Promise<Response> {
  const action = body.action as Action;
  if (!ACTIONS.includes(action)) return bad(`action must be one of ${ACTIONS.join(", ")}`);
  if (action === "list") {
    const placeId = body.place_id ?? null;
    if (placeId !== null && !isUuid(placeId)) return bad("place_id must be a place id");
    const rows = await deps.store.list(placeId, LIST_LIMIT);
    return json({ ok: true, action, livemode: deps.livemode, stripe_ready: deps.stripe !== null, rows });
  }
  if (action === "resync") return await resync(deps, body);
  if (action === "release_reservation") return await release(deps, body);
  return await setOverride(deps, body);
}

/** The whole door: a super-admin, then the action. The deps are built only
 *  after the caller passes, so a refused caller reads nothing. */
export async function handleAdminPremierOps(req: Request): Promise<Response> {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Obj>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const key = boostStripeKey();
  return await adminPremierOps({
    store: adminOpsStore(ctx.admin),
    stripe: key ? stripeClient(key) : null,
    livemode: boostLivemode(),
    nowMs: Date.now(),
    actorId: ctx.user.id,
    audit: (rec) => recordAdminOperatorEvent(ctx.admin, rec),
  }, bodyRes.body);
}
