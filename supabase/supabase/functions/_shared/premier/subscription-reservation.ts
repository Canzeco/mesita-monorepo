// A Premier subscription reservation already there (MESITA-6462, split from
// subscription-checkout.ts, MESITA-7052): what Stripe says of it now, and
// the start's answer from it.

import { json } from "../core/http.ts";
import type { RefillTier } from "./premier-purchase.ts";
import type { SubscriptionRow } from "./premier-subscriptions.ts";
import { alreadyActive, RECONCILE_AFTER_MS, type SubscriptionDoorDeps } from "./subscription-checkout.ts";

// ── A reservation already there ────────────────────────────────────────────

type Resolved =
  | { kind: "open"; url: string; sessionId: string }
  | { kind: "complete" }
  | { kind: "gone" }
  | { kind: "pending" };

/** The session a reservation opened, found among its payer's sessions by
 *  metadata.flow_id (a create that timed out leaves no id on the row). */
export async function findSessionByFlow(deps: SubscriptionDoorDeps, row: SubscriptionRow, customer: string | null): Promise<Record<string, unknown> | null> {
  if (!customer || !row.flow_id) return null;
  const list = await deps.stripe!("GET", "checkout/sessions", { customer, limit: 20 });
  const all = (list.data ?? []) as Record<string, unknown>[];
  return all.find((s) => (s.metadata as Record<string, unknown> | undefined)?.flow_id === row.flow_id) ?? null;
}

/** What Stripe says of a reservation now. Writes only the session it found
 *  (setSession); the caller releases a gone one. */
async function resolveReservation(deps: SubscriptionDoorDeps, row: SubscriptionRow): Promise<Resolved> {
  const nowMs = deps.now();
  let session: Record<string, unknown> | null = null;
  if (row.stripe_checkout_session_id) {
    session = await deps.stripe!("GET", `checkout/sessions/${encodeURIComponent(row.stripe_checkout_session_id)}`);
  } else {
    if (nowMs - Date.parse(row.created_at) < RECONCILE_AFTER_MS) return { kind: "pending" };
    session = await findSessionByFlow(deps, row, row.payer_id ? await deps.store.customerOf(row.payer_id, row.livemode) : null);
    if (!session) return { kind: "gone" };
    const expires = typeof session.expires_at === "number" ? new Date(session.expires_at * 1000).toISOString() : null;
    await deps.store.setSession(row.id, String(session.id), expires);
  }
  if (session.status === "complete") return { kind: "complete" };
  if (session.status !== "open") return { kind: "gone" };
  // Stripe closes an expired session lazily; past its time it is closed here.
  const expiresMs = typeof session.expires_at === "number" ? session.expires_at * 1000 : Infinity;
  if (expiresMs <= nowMs) {
    try {
      await deps.stripe!("POST", `checkout/sessions/${encodeURIComponent(String(session.id))}/expire`);
      return { kind: "gone" };
    } catch {
      return { kind: "complete" }; // paid in the last second: Stripe's word stands
    }
  }
  return typeof session.url === "string" ? { kind: "open", url: session.url, sessionId: String(session.id) } : { kind: "pending" };
}

/** `clear` when the reservation ended (released here) or a Response. */
export async function answerReservation(deps: SubscriptionDoorDeps, row: SubscriptionRow, userId: string, tier: RefillTier): Promise<"clear" | Response> {
  const mine = row.payer_id === userId;
  const nowMs = deps.now();
  const expiresMs = row.expires_at ? Date.parse(row.expires_at) : NaN;
  const settled = row.stripe_checkout_session_id !== null && row.status === "pending_checkout";
  // Another payer's live Checkout: refused before any Stripe call.
  if (!mine && settled && Number.isFinite(expiresMs) && expiresMs > nowMs) return alreadyActive(row.expires_at);
  if (!mine && !settled && nowMs - Date.parse(row.created_at) < RECONCILE_AFTER_MS) return alreadyActive(row.expires_at);

  const r = await resolveReservation(deps, row);
  if (r.kind === "gone") {
    await deps.store.release(row.id);
    return "clear";
  }
  if (r.kind === "open" && mine && row.tier === tier) {
    return json({ ok: true, url: r.url, mode: "subscription", flow_id: row.flow_id, expires_at: row.expires_at, resumed: true });
  }
  if (r.kind === "open" && mine) {
    // The same payer's Checkout for the other tier: closed, then this start.
    try {
      await deps.stripe!("POST", `checkout/sessions/${encodeURIComponent(r.sessionId)}/expire`);
    } catch {
      return alreadyActive(row.expires_at);
    }
    await deps.store.release(row.id);
    return "clear";
  }
  return alreadyActive(r.kind === "complete" ? null : row.expires_at);
}
