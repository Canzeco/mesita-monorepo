// Waiter-led pay, the guest's side (MESITA-4823). The guest shows one general
// QR; the waiter sends the bill; the guest's Pay and the waiter's Receive, in any
// order, close it (MESITA-4889). Every number
// is the server's: the screen never works one out.

import type { SupabaseClient } from "@supabase/supabase-js";
import { invokeEF } from "./_invoke";

export type BillState = "open" | "sent" | "accepted" | "confirming" | "paid" | "declined" | "cancelled" | "expired";

export type GuestBill = {
  id: string;
  state: BillState;
  version: number;
  currency: string;
  bill_cents: number | null;
  tip_cents: number;
  expires_at: string;
  attempt_id: string | null;
  tab_id: string | null;
  test_mode: boolean;
  /** The waiter already tapped Receive on this version (MESITA-4889). */
  waiter_ready?: boolean;
  /** What the waiter said they took, even if the bill changed since. */
  took_cents?: number | null;
  /** MESITA-5230: the side that left mid-handshake, so the bill ended. */
  left_by?: "guest" | "waiter" | null;
  place: { id: string; name: string | null; photo_url: string | null };
  quote: {
    credit_cents: number;
    outside_bill_cents: number;
    tip_cents: number;
    /** What the guest pays the place, outside Mesita: the rest plus the tip. */
    outside_cents: number;
    cashback_bps: number;
    cashback_cents: number;
    /** One bill's ceiling was reached. */
    cashback_capped?: boolean;
  } | null;
};

/** What the waiter is typing now (MESITA-4883): shown, never paid. */
export type BillTyping = { bill_cents: number; tip_cents: number; step: "bill" | "tip" | "code" };

export type PayCode = { url: string; expires_at: string };

export async function apiGetPayCode(
  client: SupabaseClient,
  args: { mint?: boolean; bill_id?: string; place_id?: string } = {},
): Promise<{ code: PayCode | null; bill: GuestBill | null; typing?: BillTyping | null; closed?: boolean }> {
  return await invokeEF<{ code: PayCode | null; bill: GuestBill | null; typing?: BillTyping | null; closed?: boolean }>(client, "consumer-web-get-pay-code", args);
}

export async function apiAnswerBill(
  client: SupabaseClient,
  args: { bill_id: string; action: "accept" | "decline" | "not_mine" | "cancel"; version?: number },
): Promise<{ outcome: string; attempt_id: string | null; tab_id: string | null; status: string | null }> {
  return await invokeEF(client, "consumer-web-answer-bill", args);
}

/** A bill that needs the guest: to answer, or to pay. */
export function billNeedsGuest(b: GuestBill | null): b is GuestBill {
  return !!b && (b.state === "sent" || b.state === "accepted" || b.state === "confirming");
}
