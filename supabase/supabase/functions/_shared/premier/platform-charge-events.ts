// charge.refunded · charge.dispute.created · charge.dispute.closed on
// Mesita's own account (MESITA-5672, MESITA-5786, MESITA-6466): the row is
// stamped. Split from platform-events.ts (MESITA-7048).

import type { EventAnswer } from "../wallet/connect-event-shape.ts";
import { logEvent } from "../places/place-create-row.ts";
import { PLACE_CREATE_STAMP_FROM, stampFromStripe } from "../places/place-create-refunds.ts";
import { readRefillPurchase, REFILL_STAMP_FROM, stampRefillPurchase } from "./refill-purchase-rows.ts";
import { ignored, type PlatformDeps, type PlatformEvent } from "./platform-event-deps.ts";
import { idOf, metadataOf, paymentIntentOf, type Target, targetOfCharge } from "./platform-event-target.ts";

// ── charge.refunded · charge.dispute.created ───────────────────────────────

export async function chargeRefunded(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const charge = event.data?.object ?? {};
  const meta = metadataOf(charge);
  const pi = paymentIntentOf(charge);
  const target = await targetOfCharge(deps, meta, pi);
  if (!target) {
    console.log("[platform-events] not_mesita", tag);
    return ignored("not_mesita");
  }
  if (charge.refunded !== true) {
    // Part of the charge went back: the sale stands, the row keeps its status.
    console.log("[platform-events] partial_refund", tag, JSON.stringify({ ...idOf(target), amount_refunded: charge.amount_refunded ?? null }));
    return { status: 200, body: { ok: true, kind: target.kind, ...idOf(target), outcome: "partial_refund_logged" } };
  }
  return await stamp(deps, event, target, "refunded");
}

export async function disputeCreated(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const dispute = event.data?.object ?? {};
  const pi = paymentIntentOf(dispute);
  const target = pi ? await targetOfCharge(deps, {}, pi) : null;
  if (!target) {
    console.log("[platform-events] dispute_unmatched", tag, pi ?? "");
    return ignored("dispute_unmatched");
  }
  const disputeId = typeof dispute.id === "string" ? dispute.id : null;
  return await stamp(deps, event, target, "disputed", disputeId);
}

/** charge.dispute.closed: the purchase keeps its stamp whichever way it ended. */
export async function disputeClosed(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const dispute = event.data?.object ?? {};
  const pi = paymentIntentOf(dispute);
  const target = pi ? await targetOfCharge(deps, {}, pi) : null;
  if (!target) {
    console.log("[platform-events] dispute_unmatched", tag, pi ?? "");
    return ignored("dispute_unmatched");
  }
  console.log("[platform-events] dispute_closed", tag, JSON.stringify({ ...idOf(target), dispute_id: dispute.id ?? null, dispute_status: dispute.status ?? null }));
  return { status: 200, body: { ok: true, kind: target.kind, ...idOf(target), outcome: "dispute_closed" } };
}

/** A refund or a dispute on a row a runner holds: logged at error level and
 *  thrown, so the event answers 5xx and its row stays unprocessed with this
 *  note (noteFailure). Stripe delivers it again after the runner let go; if
 *  the row never settles before Stripe gives up (about 3 days), the nightly
 *  money check shows the event, to be stamped by hand (MESITA-5874). */
function busy(event: PlatformEvent, to: "refunded" | "disputed", what: string): never {
  console.error("[platform-events] stamp_waiting", JSON.stringify({ event_id: event.id, type: event.type, to, row: what }));
  throw new Error(`row_busy: ${what}`);
}

/** Stamps the row refunded or disputed with one conditional UPDATE from the
 *  status it was read in. A row that moved meanwhile is read again once. A
 *  row a runner holds (open, creating) is busy(): the event answers 5xx and
 *  Stripe delivers it again after the runner let go. Any other status is
 *  left as it is. */
async function stamp(
  deps: PlatformDeps,
  event: PlatformEvent,
  target: Target,
  to: "refunded" | "disputed",
  disputeId: string | null = null,
): Promise<EventAnswer> {
  const level = to === "disputed" ? "error" : "log";
  const answer = (outcome: string, from: string): EventAnswer => ({
    status: 200,
    body: { ok: true, kind: target.kind, ...idOf(target), outcome, from },
  });

  if (target.kind === "place_create") {
    let row = target.row;
    for (let pass = 0; pass < 2; pass++) {
      if (row.status === "open" || row.status === "creating") busy(event, to, `place_create ${row.id} is ${row.status}`);
      if (!PLACE_CREATE_STAMP_FROM[to].includes(row.status)) return answer("unchanged", row.status);
      if (await stampFromStripe(deps.placeDb, row, to)) {
        logEvent(to, { row_id: row.id, via: "stripe_event", event_id: event.id, from: row.status, dispute_id: disputeId }, level);
        return answer(to, row.status);
      }
      row = (await deps.placeDb.get(row.id)) ?? row;
    }
    throw new Error(`row_moving: place_create ${row.id}`);
  }

  let purchase = target.purchase;
  for (let pass = 0; pass < 2; pass++) {
    if (purchase.status === "open") busy(event, to, `premier_refill ${purchase.id} is open`);
    if (!REFILL_STAMP_FROM[to].includes(purchase.status)) return answer("unchanged", purchase.status);
    if (await stampRefillPurchase(deps.admin, purchase, to)) {
      console[level](
        `[premier-refill] ${to}`,
        JSON.stringify({ purchase_id: purchase.id, place: purchase.place_id, via: "stripe_event", event_id: event.id, from: purchase.status, dispute_id: disputeId }),
      );
      return answer(to, purchase.status);
    }
    purchase = (await readRefillPurchase(deps.admin, { id: purchase.id })) ?? purchase;
  }
  throw new Error(`row_moving: premier_refill ${purchase.id}`);
}
