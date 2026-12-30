// What Mesita Wallet may push (MESITA-8062, docs/notifications/notifications-and-push.md):
// a notice about one of the guest's own places, while `wallet_push` is on. Mesita Wallet
// shows no place its guest did not add, so a notice whose place is not theirs,
// or is not known, is not sent there. A failed read sends nothing.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagOn } from "../core/flags.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { readOwnPlaces } from "../my-places/own.ts";
import { isUuid } from "../places/place-id.ts";

/** Kinds Mesita Wallet never tells: bids, and what belongs to a place's team or to its
 *  guarantor. The phone lists none of them either, but for bank_changed
 *  (features/notifications/seen.ts): with no place in it, it cannot pass here. */
const NEVER = new Set(["bid_ended", "bids_open", "commerce_ended", "guarantor_debt", "bank_changed", "place_reported"]);

type Notice = { kind: string; payload: Record<string, unknown> };

/** Whether the kind alone, or a won bid's credit, keeps a notice out of Mesita Wallet. */
function neverInWallet(notice: Notice): boolean {
  return NEVER.has(notice.kind) || typeof notice.payload.bid_id === "string";
}

async function placeOf(admin: SupabaseClient, notice: Notice): Promise<string | null> {
  const { place_id: placeId, reservation_id: reservationId } = notice.payload;
  if (isUuid(placeId)) return placeId as string;
  if (!isUuid(reservationId)) return null;
  const { data, error } = await admin.from("reservations").select("place_id").eq("id", reservationId as string).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { place_id?: string } | null)?.place_id ?? null;
}

async function refusal(admin: SupabaseClient, event: { notificationId: string; consumerId: string }): Promise<string | null> {
  if (!(await flagOn(admin, "wallet_push"))) return "flag_off";
  const { data, error } = await admin.from("consumer_notifications").select("kind, payload").eq("id", event.notificationId).maybeSingle();
  if (error || !data) return "unreadable";
  const row = data as { kind?: unknown; payload?: unknown };
  const notice: Notice = {
    kind: typeof row.kind === "string" ? row.kind : "",
    payload: (row.payload && typeof row.payload === "object" ? row.payload : {}) as Record<string, unknown>,
  };
  if (neverInWallet(notice)) return "not_for_wallet";
  const placeId = await placeOf(admin, notice);
  if (!placeId) return "no_place";
  const own = await readOwnPlaces(admin, event.consumerId, paymentsLivemode(), placeId);
  return own.length > 0 ? null : "not_own_place";
}

/** Whether this notice goes to the guest's Mesita Wallet installs. Never throws; a
 *  refusal is one log line, with no token and no guest. */
export async function walletMayHear(admin: SupabaseClient, event: { notificationId: string; consumerId: string }): Promise<boolean> {
  let reason: string | null;
  try {
    reason = await refusal(admin, event);
  } catch {
    reason = "unreadable";
  }
  if (reason) console.log("[push] wallet", JSON.stringify({ notification_id: event.notificationId, not_sent: reason }));
  return reason === null;
}
