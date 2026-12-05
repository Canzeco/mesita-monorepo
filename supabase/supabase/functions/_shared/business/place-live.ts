// The writers' side of a place's Realtime topic (MESITA-5806; spec L1).
//
// Where a row the Business Console's Monitor lists is written or changes
// status, the writer tells the place: publishToPlace(place, { kind, id }).
// The open console re-reads its list through business-place-monitor-list.
//
//   voucher      a voucher purchase credited, or refunded
//   payment      a card payment paid (settlePaidPayment: the Connect
//                receiver, the settle cron, the guest's payment poll), or
//                refunded
//   bill         a bill opened, accepted, declined, paid (received, accepted
//                last, cash received) or ended
//   gift         a credit link sent, or claimed (MESITA-5892)
//   reservation  a guest's booking created (reservation-book.ts), or its
//                status, call or time changed (reservation-doc.ts, the write
//                door; MESITA-5892)
//
// A sweep that ends many bills tells each place once (tellPlaces), with no
// id: a burst of rows is one re-read.
//
// These helpers find the place when the writer holds only the row's id, and
// keep publishToPlace's promises: never a throw, never a failed write, an
// event that is a nudge with no amount and no guest. With the flag `realtime`
// off nothing is published (the place read still happens when the caller
// does not know the place; it is one primary-key read).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { publishToPlace } from "../core/realtime.ts";
import { flagOn } from "../core/flags.ts";

export type PlaceRowKind = "voucher" | "payment" | "bill" | "gift" | "reservation";

const TABLE: Record<PlaceRowKind, string> = {
  voucher: "wallet_purchases",
  payment: "wallet_payments",
  bill: "pay_bills",
  gift: "wallet_gifts",
  reservation: "reservations",
};

/**
 * Tell the place that one of its rows changed. `placeId` when the caller
 * knows it; otherwise it is read from the row. False when nothing was
 * published (flag off, row gone, a failed read or publish). Never throws.
 */
export async function tellPlace(
  admin: SupabaseClient,
  kind: PlaceRowKind,
  id: string,
  placeId?: string | null,
): Promise<boolean> {
  try {
    let place = typeof placeId === "string" && placeId ? placeId : null;
    if (!place) {
      const { data, error } = await admin.from(TABLE[kind]).select("place_id").eq("id", id).maybeSingle();
      if (error) {
        console.error(`[place-live] ${kind} place read failed:`, error.message);
        return false;
      }
      place = (data as { place_id?: string | null } | null)?.place_id ?? null;
      if (!place) return false;
    }
    return await publishToPlace(admin, place, { kind, id });
  } catch (e) {
    console.error(`[place-live] ${kind} not told:`, e instanceof Error ? e.message : e);
    return false;
  }
}

/**
 * Tell each of these places once that rows of `kind` changed, with no id
 * (MESITA-5892): the bill sweep ends many tickets in one run and a place
 * hears one message for all of them. The flag is read once first: off,
 * nothing is read or sent per place. Answers how many places were told.
 * Never throws.
 */
export async function tellPlaces(admin: SupabaseClient, kind: PlaceRowKind, placeIds: Iterable<string>): Promise<number> {
  try {
    const places = [...new Set([...placeIds].filter((p) => typeof p === "string" && p !== "").map((p) => p.toLowerCase()))];
    if (places.length === 0 || !(await flagOn(admin, "realtime"))) return 0;
    let told = 0;
    for (const place of places) if (await publishToPlace(admin, place, { kind })) told++;
    return told;
  } catch (e) {
    console.error(`[place-live] ${kind} places not told:`, e instanceof Error ? e.message : e);
    return 0;
  }
}
