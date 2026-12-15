// The waiter's calls for Pay Bill. Every rule and peso is the server's. The
// waiter sees the guest's first name, never a photo and never the balance.

import { WAITER_CANCEL_NOTE_MAX, type WaiterCancelReason } from "@mesita/place-profile/lib/ticket-catalog";
import { post } from "./visit-api";
import { phoneKeys } from "./waiter-phone";

export type BillState = "open" | "sent" | "accepted" | "confirming" | "paid" | "declined" | "cancelled" | "expired";

export type Bill = {
  id: string;
  state: BillState;
  /** An edit carries the version the screen read (409 stale otherwise). */
  version: number;
  currency: string;
  bill_cents: number | null;
  tip_cents: number;
  /** The credit the bill uses, from the moment it is sent. */
  credit_cents: number;
  outside_bill_cents: number | null;
  /** What to collect at the table; 0 on a card bill. */
  outside_cents: number | null;
  /** How the guest pays: credits alone, cash at the table, or a card through
   *  Mesita. Null until the guest's Pay. */
  tender?: "credits" | "card" | "cash" | null;
  /** A card bill's charge (the rest of the bill and the tip); null otherwise. */
  card_cents?: number | null;
  expires_at: string;
  updated_at: string;
  test_mode: boolean;
  /** The waiter tapped "Not yet" on the guest's "I paid": the bill is back
   *  with the guest. */
  not_received?: boolean;
  /** A payment past the review cap: Mesita settles it by hand. */
  checking?: boolean;
  /** The guest's phone is quiet on its turn; the server ends the ticket in
   *  about `closes_in_s`. */
  other_quiet?: { quiet_s: number; closes_in_s: number } | null;
  /** The side that went silent mid-handshake, so the bill ended. */
  left_by?: "guest" | "waiter" | null;
  /** The ticket's one clock (== expires_at): the scan plus 10 minutes; it
   *  never moves. */
  deadline_at?: string;
  /** Who ended it: the waiter's or guest's cancel, or the clock. */
  ended_by?: "guest" | "waiter" | "timer" | null;
  /** The guest said this is not their bill. */
  not_mine?: boolean;
  /** Why a cancelled or expired ticket ended, a key of the catalog's
   *  VISIT_CANCEL_REASONS; null while it runs. */
  cancel_reason?: string | null;
  /** The bill's public Realtime topic, `bill:<channel_key>`, while it runs
   *  and the flag bill_realtime is on; else null. With one the page also
   *  listens (useBillLive); the 5 s read runs either way. */
  topic?: string | null;
};

/** `server_time`: the server's clock at the read, for the ticket's timer. */
export type BillRead = { bill: Bill; place: { id: string; name: string | null }; guest_name?: string | null; server_time?: string };

export type Refused = { refused: true; code: string; error: string };

/** A refusal keeps the server's code and sentence. The screens say it in the
 *  waiter's language where the catalog has the code (refusalText in
 *  src/i18n/words.ts). */
const refused = (data: Record<string, unknown>, fallback: string): Refused => {
  const code = typeof data.code === "string" ? data.code : "refused";
  return { refused: true, code, error: typeof data.error === "string" ? data.error : fallback };
};

/** Whether a door's answer is a refusal. */
export const isRefused = (r: unknown): r is Refused => typeof r === "object" && r !== null && (r as Partial<Refused>).refused === true;

/** One waiter door: its answer, the server's refusal, or "failed" (no answer,
 *  a 5xx, or a body that is not JSON). */
async function call<T>(name: string, body: Record<string, unknown>, fallback: string): Promise<T | Refused | "failed"> {
  const { res, data } = await post(name, body);
  if (data?.ok) return data as T;
  if (!res || res.status >= 500 || !data) return "failed";
  return refused(data, fallback);
}

export type Staff = { place_id: string; staff_token: string };
const keyed = (s: Staff) => ({ place_id: s.place_id, staff_token: s.staff_token });

/** The staff key, from the guest's QR or a bill: the scan is the key. 404
 *  code_gone: the QR expired. The call carries this phone's pairing keys;
 *  403 pair_needed when none is the place's. */
export const signIn = (by: { token: string } | { bill_id: string }) =>
  call<{ place: { id: string; name: string | null }; staff_token: string }>("service-sign-in", { ...by, phone_keys: phoneKeys() }, "Couldn't open the bill. Try again.");

/** Pairs this phone with a place from the owner's pairing link. */
export const pairPhone = (pairToken: string, label: string) =>
  call<{ place: { id: string; name: string | null }; phone_key: string }>("service-phone-pair", { pair_token: pairToken, label }, "Couldn't pair this phone. Try again.");

/** The 403 that asks for a new key: sign in again, silently, and retry. */
export const SCAN_NEEDED = "scan_needed";

/** A value kept in this tab's sessionStorage, or null when none is (or the
 *  storage cannot be read). */
function readTab<T>(key: string): T | null {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}
/** Keeps a value in this tab's sessionStorage; null removes it. In private
 *  mode nothing is kept and the caller falls back on its own. */
function keepTab(key: string, value: unknown): void {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch {
    // Private mode: nothing kept.
  }
}

// The staff key of one bill, in this tab only: nothing about the phone is
// remembered. Without it the bill signs in again by its id.
const staffKey = (billId: string) => `mesita.bill.${billId}`;
export const readBillStaff = (billId: string): Staff | null => readTab<Staff>(staffKey(billId));
export const keepBillStaff = (billId: string, staff: Staff | null): void => keepTab(staffKey(billId), staff);

/** What was typed, kept in this tab so a reload loses nothing and a bill the
 *  guest sends back opens as it was typed. `pct` is the percent chip the tip was picked with; absent, the
 *  tip was typed. */
export type BillDraft = { bill: number; tip: number; pct?: number | null };
const draftKey = (billId: string) => `mesita.bill-draft.${billId}`;
export const readBillDraft = (billId: string): BillDraft | undefined => readTab<BillDraft>(draftKey(billId)) ?? undefined;
export const keepBillDraft = (billId: string, draft: BillDraft | null): void => keepTab(draftKey(billId), draft);

/** What is on the keypad, for the guest's screen. Display only: a lost one is
 *  nothing. It travels only as a `typing` Broadcast event on the bill's
 *  topic, so off the topic the guest sees the bill once it is sent. */
export type Typing = { bill_cents: number; tip_cents: number; step: "bill" | "tip" };

export const openBill = (staff: Staff, by: { token: string } | { again_bill_id: string }) =>
  call<{ bill_id: string; server_time?: string }>("service-bill-open", { ...keyed(staff), ...by }, "Couldn't open the bill. Try again.");

export const sendBill = (staff: Staff, args: { bill_id: string; version: number; bill_cents: number; tip_cents: number }) =>
  call<{ version: number; deadline_at?: string | null; server_time?: string }>("service-bill-send", { ...keyed(staff), ...args }, "Couldn't send the bill. Try again.");

export const getBill = (staff: Staff, bill_id: string) => call<BillRead>("service-bill-get", { ...keyed(staff), bill_id }, "Couldn't read the bill.");

/** THE AWAY READ: the page is leaving the screen (a locked
 *  phone) with `bill_id` live. The server stamps the waiter seen and excuses
 *  their silence for its lock allowance; it ends nothing. Fire and forget:
 *  kept alive past the page, never retried. */
export function awayBill(staff: Staff, bill_id: string): void {
  void post("service-bill-get", { ...keyed(staff), bill_id, away: true }, { keepalive: true });
}

/** THE GUEST FIRST, THEN THE WAITER: only after the guest's "I paid" can the
 *  waiter answer it. Receive closes the bill; "Not yet" sends it back to the
 *  guest. Both name the version on the screen. */
export const receiveBill = (staff: Staff, bill_id: string, version: number) =>
  call<{ outcome: string }>("service-bill-close", { ...keyed(staff), bill_id, action: "receive", version }, "Couldn't reach Mesita. Tap again.");
export const notYetBill = (staff: Staff, bill_id: string, version: number) =>
  call<{ outcome: string }>("service-bill-close", { ...keyed(staff), bill_id, action: "not_yet", version }, "Couldn't reach Mesita. Tap again.");

/** The ✕: ends the ticket for both sides in every live state. Always with
 *  the reason the waiter picked (the catalog's WAITER_CANCEL_REASONS, stored
 *  on the ticket) and, for "other", an optional note; a blank note is none.
 *  No cancel leaves this page without a reason. 409 paid | confirming |
 *  ended; a 5xx (503 try_again) reads as "failed". */
export type CancelWhy = { reason: WaiterCancelReason; note?: string | null };

/** The note as typed, cut at WAITER_CANCEL_NOTE_MAX characters counted as
 *  the server counts them (code points): an emoji is one, so a
 *  note the field takes is a note service-bill-close takes. */
export const clipNote = (text: string): string => {
  const chars = [...text];
  return chars.length > WAITER_CANCEL_NOTE_MAX ? chars.slice(0, WAITER_CANCEL_NOTE_MAX).join("") : text;
};
export const closeBill = (staff: Staff, bill_id: string, why: CancelWhy) => {
  const note = why.reason === "other" ? (why.note ?? "").replace(/\s+/g, " ").trim() : "";
  return call<{ outcome: string }>("service-bill-close", { ...keyed(staff), bill_id, action: "cancel", reason: why.reason, ...(note ? { note } : {}) }, "Couldn't reach Mesita. Tap again.");
};
