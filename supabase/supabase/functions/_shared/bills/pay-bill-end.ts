// How a ticket ends (MESITA-5230, MESITA-5236): each side's read stamps it,
// a silent side or the clock ends it through endTicket, the one door, and
// the guest is told.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { AWAY_SECONDS, type PayBillGrace } from "../wallet/money-config.ts";
import { callTabRpc } from "./tab.ts";
import { readWalletPlaces } from "../wallet/wallet.ts";
import { insertConsumerNotification } from "../reservations/reservation-notification.ts";
import type { VisitCancelReason } from "../tickets/catalog.ts";
import { tellPlace } from "../business/place-live.ts";
import { type BillRow, type EndBy, type EndedBy, readBill, TICKET_MIN } from "./pay-bill.ts";
import { goneSeconds } from "./pay-bill-quiet.ts";

/** Stamps `side` on the bill; when the other side is gone or the clock ran
 *  out, ends the ticket through endTicket. Returns the bill as it now stands.
 *  Never throws on the ending: a failed end leaves it for the next poll. */
export async function seeBill(admin: SupabaseClient, b: BillRow, side: "guest" | "waiter", grace: PayBillGrace): Promise<BillRow> {
  if (!["open", "sent", "declined", "accepted"].includes(b.status) || b.ended_by || b.left_by) return b;
  const r = await callTabRpc(admin, "pay_bill_seen", { p_bill_id: b.id, p_side: side, p_gone_seconds: goneSeconds(side, grace) });
  const left = r.ok === true && (r.left === "guest" || r.left === "waiter") ? r.left : null;
  const by: EndBy | null = r.ok === true && r.deadline_passed === true ? "timer" : left ? `left:${left}` : null;
  if (!by) return b;
  try {
    await endTicket(admin, b, by);
  } catch (err) {
    console.error(`[pay-bill] see ${b.id}: ${errorMessage(err)}`);
  }
  return (await readBill(admin, b.id)) ?? b;
}

/** THE AWAY READ (MESITA-5940): `side`'s screen is leaving (a locked phone,
 *  another app) with this bill live. pay_bill_away stamps it seen and excuses
 *  its silence for `seconds` more (AWAY_SECONDS), so its grace runs from there. Ends
 *  nothing and judges nothing: the next read does. Returns the allowance's
 *  end, or null when the bill no longer runs. */
export async function awayBill(admin: SupabaseClient, billId: string, side: "guest" | "waiter", seconds = AWAY_SECONDS): Promise<string | null> {
  const r = await callTabRpc(admin, "pay_bill_away", { p_bill_id: billId, p_side: side, p_seconds: seconds });
  if (r.ok !== true) throw new Error(`pay_bill_away: ${String(r.code ?? "refused")}`);
  return typeof r.away_until === "string" ? r.away_until : null;
}

type EndResult =
  | { ok: true; outcome: "ended" | "already"; endedBy: EndedBy | null; leftBy: "guest" | "waiter" | null }
  | { ok: false; code: "paid" | "confirming" | "live" | "forbidden" | "gone" | "try_again" | "bad_request"; tabId?: string | null };

/** THE ONE DOOR that ends a ticket (MESITA-5236): either side's ✕, the timer
 *  and a silent side. pay_bill_end does it in one locked transaction, an
 *  accepted bill's held credit freed with it (MESITA-5452); it refuses a paid
 *  bill, one whose payment is going through (confirming) and, for the timer,
 *  one still on its clock (live). A fresh ending logs one line and tells the
 *  guest (not for their own ✕). `scope` names the caller for its checks.
 *  `why` (MESITA-5702) is the reason and note stored with the ending: a key of
 *  VISIT_CANCEL_REASONS and at most 140 characters; pay_bill_end refuses
 *  another key (bad_request) and, with none, stores the reason who ended it
 *  gives. Each is sent only when set. */
export async function endTicket(
  admin: SupabaseClient,
  b: BillRow,
  by: EndBy,
  scope: { placeId?: string; consumerId?: string } = {},
  why: { reason?: VisitCancelReason | null; note?: string | null } = {},
  live: { places?: Set<string> } = {},
): Promise<EndResult> {
  const r = await callTabRpc(admin, "pay_bill_end", {
    p_bill_id: b.id,
    p_by: by,
    p_place_id: scope.placeId ?? (by === "guest" ? null : b.place_id),
    p_consumer_id: scope.consumerId ?? (by === "guest" ? b.consumer_id : null),
    ...(why.reason ? { p_reason: why.reason } : {}),
    ...(why.note ? { p_note: why.note } : {}),
  });
  if (r.ok !== true) {
    const code = String(r.code ?? "gone");
    return { ok: false, code: (["paid", "confirming", "live", "forbidden", "gone", "bad_request"].includes(code) ? code : "try_again") as "gone", tabId: (r.tab_id as string | null | undefined) ?? null };
  }
  const endedBy = (r.ended_by ?? null) as EndedBy | null;
  const leftBy = (r.left_by ?? null) as "guest" | "waiter" | null;
  if (r.outcome === "ended") {
    console.log("[pay-bill] ended", JSON.stringify({
      bill_id: b.id,
      by,
      status_before: r.status_before ?? b.status,
      secs_since_created: Math.round((Date.now() - (Date.parse(b.deadline_at) - TICKET_MIN * 60_000)) / 1000),
      livemode: b.livemode,
    }));
    if (by !== "guest") await tellGuest(admin, b, by);
    // MESITA-5806: the place's open Monitor re-reads its lists. A sweep
    // passes `live.places` and tells each place once at its end (MESITA-5892).
    if (live.places) live.places.add(b.place_id);
    else await tellPlace(admin, "bill", b.id, b.place_id);
    return { ok: true, outcome: "ended", endedBy, leftBy };
  }
  return { ok: true, outcome: "already", endedBy, leftBy };
}

/** What the guest's notification says ended it. Pure. */
export function endedOf(by: Exclude<EndBy, "guest">): { ended: "waiter" | "timer" | "left"; left: "guest" | "waiter" | null } {
  if (by === "waiter" || by === "timer") return { ended: by, left: null };
  return { ended: "left", left: by === "left:guest" ? "guest" : "waiter" };
}

/** The guest's Me › Notifications row for a ticket that ended unpaid: one
 *  per bill (the unique key). Words: a failed write is logged, never fails.
 *  Exported for guest-bill.ts: pay_bill_accept ends an older expired bill
 *  itself and answers its id (MESITA-6202). */
export async function tellGuest(admin: SupabaseClient, b: BillRow, by: Exclude<EndBy, "guest">) {
  const places = await readWalletPlaces(admin, [b.place_id]);
  const place = places.ok ? places.places.get(b.place_id) : undefined;
  const { error } = await insertConsumerNotification(admin, {
    consumer_id: b.consumer_id,
    kind: "ticket_ended",
    payload: {
      key: b.id,
      place_id: b.place_id,
      place_name: place?.name ?? null,
      place_photo_url: place?.photo ?? null,
      ...endedOf(by),
      amount_cents: b.bill_cents === null ? null : b.bill_cents + b.tip_cents,
      currency: b.currency,
    },
  });
  if (error && error.code !== "23505") console.error(`[pay-bill] ticket_ended ${b.id}: ${error.message}`);
}
