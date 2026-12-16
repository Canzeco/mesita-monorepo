// charge.refunded · charge.dispute.created · charge.dispute.closed on
// Mesita's own account (MESITA-5672, MESITA-5786, MESITA-6466): the row is
// stamped, the referral commission brought up to what Stripe says
// (MESITA-7132), an add's subscription run through the Premier rule. Split from platform-events.ts (MESITA-7048).

import type { EventAnswer } from "../wallet/connect-event-shape.ts";
import { chargeChanged } from "../partners/commission.ts";
import type { PartnerPurchaseKind } from "../partners/admin.ts";
import { isSubscriptionRow, logEvent } from "../places/place-create-row.ts";
import { PLACE_CREATE_STAMP_FROM, stampFromStripe } from "../places/place-create-refunds.ts";
import { PREMIER_SUBSCRIPTION_KIND } from "./subscription-checkout.ts";
import { premierChargeRefunded, premierDisputeCreated } from "./subscription-endings.ts";
import { readRefillPurchase, REFILL_STAMP_FROM, stampRefillPurchase } from "./premier-purchase.ts";
import { ignored, type PlatformDeps, type PlatformEvent, subDeps } from "./platform-event-deps.ts";
import { idOf, metadataOf, paymentIntentOf, type Target, targetOfCharge } from "./platform-event-target.ts";

// ── charge.refunded · charge.dispute.created ───────────────────────────────

export async function chargeRefunded(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const charge = event.data?.object ?? {};
  const meta = metadataOf(charge);
  const pi = paymentIntentOf(charge);
  const target = await targetOfCharge(deps, meta, pi);
  if (!target) {
    const premier = pi && mayBeSubscriptionCharge(meta) && typeof charge.id === "string"
      ? await premierChargeRefunded(subDeps(deps), event.id, charge.id, pi)
      : null;
    if (premier) return premier;
    console.log("[platform-events] not_mesita", tag);
    return ignored("not_mesita");
  }
  let answer: EventAnswer;
  if (charge.refunded !== true) {
    // Part of the charge went back: the sale stands, the row keeps its status.
    console.log("[platform-events] partial_refund", tag, JSON.stringify({ ...idOf(target), amount_refunded: charge.amount_refunded ?? null }));
    answer = await withCommission(deps, target, "refund", { status: 200, body: { ok: true, kind: target.kind, ...idOf(target), outcome: "partial_refund_logged" } });
  } else {
    answer = await withCommission(deps, target, "refund", await stamp(deps, event, target, "refunded"));
  }
  return await withAddSubscription(target, answer, () =>
    pi && typeof charge.id === "string" ? premierChargeRefunded(subDeps(deps), event.id, charge.id, pi) : Promise.resolve(null));
}

/** MESITA-6466: an add sold with a subscription also runs the Premier rule
 *  for the same charge (premierChargeRefunded · premierDisputeCreated): a
 *  refund under the Premier line keeps it, a full one or a dispute ends it.
 *  Its answer rides as `premier`; a 5xx of its own is the event's 5xx, so
 *  Stripe delivers it again (the add's stamp is a no-op the second time). */
async function withAddSubscription(
  target: Target,
  answer: EventAnswer,
  premier: () => Promise<EventAnswer | null>,
): Promise<EventAnswer> {
  if (answer.status !== 200 || target.kind !== "place_create" || !isSubscriptionRow(target.row) || !target.row.stripe_subscription_id) return answer;
  const sub = await premier();
  if (!sub) return answer;
  if (sub.status >= 500) return sub;
  return { ...answer, body: { ...answer.body, premier: sub.body } };
}

export async function disputeCreated(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const dispute = event.data?.object ?? {};
  const pi = paymentIntentOf(dispute);
  const target = pi ? await targetOfCharge(deps, {}, pi) : null;
  if (!target) {
    const premier = pi ? await premierDisputeCreated(subDeps(deps), event.id, typeof dispute.id === "string" ? dispute.id : null, pi) : null;
    if (premier) return premier;
    console.log("[platform-events] dispute_unmatched", tag, pi ?? "");
    return ignored("dispute_unmatched");
  }
  const disputeId = typeof dispute.id === "string" ? dispute.id : null;
  const answer = await withCommission(deps, target, "dispute", await stamp(deps, event, target, "disputed", disputeId));
  return await withAddSubscription(target, answer, () => pi ? premierDisputeCreated(subDeps(deps), event.id, disputeId, pi) : Promise.resolve(null));
}

/** A charge no ledger here knows may be a subscription invoice's (it carries
 *  no metadata) or say it is one; a charge of another kind is never looked
 *  up. */
function mayBeSubscriptionCharge(meta: Record<string, unknown>): boolean {
  const kind = meta.mesita_kind;
  return kind === undefined || kind === null || kind === "" || kind === PREMIER_SUBSCRIPTION_KIND;
}

// ── The referral commission (MESITA-5786, MESITA-7132) ─────────────────────

/** The purchase's partner code and mode, read from the row the event named. */
function codeOf(target: Target): { kind: PartnerPurchaseKind; id: string; code: string | null; livemode: boolean } {
  return target.kind === "place_create"
    ? { kind: "place_create", id: target.row.id, code: target.row.partner_code ?? null, livemode: target.row.livemode }
    : { kind: "premier", id: target.purchase.id, code: target.purchase.partner_code ?? null, livemode: target.purchase.livemode };
}

/** After the row's own stamp: the commission of a purchase paid with a code
 *  takes what Stripe says of the charge now (partners/commission.ts
 *  chargeChanged): a refund makes it smaller, an open dispute holds it, a
 *  lost one takes it back whole, a won one lets it go on. A purchase with no
 *  code touches no partner row. A failure throws, so the event answers 5xx
 *  and Stripe delivers it again; the stamp is a no-op the second time. */
async function withCommission(deps: PlatformDeps, target: Target, why: "refund" | "dispute", answer: EventAnswer): Promise<EventAnswer> {
  const p = codeOf(target);
  if (!p.code || p.livemode !== deps.livemode || answer.status !== 200) return answer;
  const row = await chargeChanged(deps.admin, deps.stripe, p.kind, p.id, why);
  const commission = row && { commission_id: row.id, taken_back_cents: row.taken_back_cents, on_hold: row.disputed_at !== null };
  return { ...answer, body: { ...answer.body, commission } };
}

/** charge.dispute.closed: the purchase keeps its stamp whichever way it
 *  ended; the commission follows the answer. */
export async function disputeClosed(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const dispute = event.data?.object ?? {};
  const pi = paymentIntentOf(dispute);
  const target = pi ? await targetOfCharge(deps, {}, pi) : null;
  if (!target) {
    console.log("[platform-events] dispute_unmatched", tag, pi ?? "");
    return ignored("dispute_unmatched");
  }
  console.log("[platform-events] dispute_closed", tag, JSON.stringify({ ...idOf(target), dispute_id: dispute.id ?? null, dispute_status: dispute.status ?? null }));
  return await withCommission(deps, target, "dispute", { status: 200, body: { ok: true, kind: target.kind, ...idOf(target), outcome: "dispute_closed" } });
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
