// Waiter-led pay (MESITA-4823), the waiter's calls. Every rule and peso is
// the server's; nothing here names the guest.

import { WAITER_CANCEL_NOTE_MAX, type WaiterCancelReason } from "@mesita/place-profile/lib/ticket-catalog";
import { post } from "./visit-api";

export type BillState = "open" | "sent" | "accepted" | "confirming" | "paid" | "declined" | "cancelled" | "expired";

export type Bill = {
  id: string;
  state: BillState;
  /** An edit carries the version the screen read (409 stale otherwise). */
  version: number;
  currency: string;
  bill_cents: number | null;
  tip_cents: number;
  /** From the moment the bill is sent (MESITA-4889). */
  credit_cents: number;
  outside_bill_cents: number | null;
  outside_cents: number | null;
  expires_at: string;
  updated_at: string;
  test_mode: boolean;
  /** The waiter tapped Receive on this version. */
  waiter_ready?: boolean;
  /** MESITA-5274: a payment past the review cap; Mesita settles it by hand. */
  checking?: boolean;
  /** What that tap said was taken, even if the bill changed since. */
  took_cents?: number | null;
  /** MESITA-5271: the other phone is quiet on its turn; the poll ends the ticket at closes_in_s (about). */
  other_quiet?: { quiet_s: number; closes_in_s: number } | null;
  /** MESITA-5230: the side that left mid-handshake, so the bill ended. */
  left_by?: "guest" | "waiter" | null;
  /** MESITA-5236: the ticket's one clock (== expires_at): the scan + 10 min
   *  (MESITA-5464), never moves. */
  deadline_at?: string;
  /** Who ended it: the waiter's or guest's cancel, or the clock. */
  ended_by?: "guest" | "waiter" | "timer" | null;
  /** The guest said this is not their bill. */
  not_mine?: boolean;
  /** Why a cancelled or expired ticket ended, a key of the catalog's
   *  VISIT_CANCEL_REASONS (MESITA-5543); null while it runs. */
  cancel_reason?: string | null;
  /** MESITA-5773: the waiter-code step. off while the flag waiter_codes is
   *  off (older servers lack it: off); needed, done, or no_codes. */
  code_step?: CodeStep;
  /** The matched code's name, once code_step is done. */
  waiter_name?: string | null;
  /** MESITA-5740/5812: the bill's public Realtime topic, `bill:<channel_key>`,
   *  while it runs and the flag bill_realtime is on; else null (older
   *  servers lack it). With one the page listens (useBillLive) instead of
   *  polling fast; without, it polls as before. */
  topic?: string | null;
  /** MESITA-5960: the Receipt's "Posted a Story" tick, while the flag
   *  story_reward is on: `can` (offer the tick, for amount_cents) or `done`
   *  (this bill earned it; lands at available_at); null or absent: no tick. */
  story?: BillStory | null;
};

export type BillStory = { state: "can" | "done"; amount_cents: number | null; available_at: string | null };

/** MESITA-5773: where the bill is on the waiter's code. */
export type CodeStep = "off" | "needed" | "done" | "no_codes";
/** `server_time`: the server's clock at the read, for the ticket's timer. */
export type BillRead = { bill: Bill; place: { id: string; name: string | null }; guest_photo: string | null; guest_name?: string | null; server_time?: string;
  /** MESITA-5727: every checkout asks "Is this your guest?" (always true). */
  guest_check?: boolean };

/** `tries_left` on a wrong code (MESITA-5773); `code_step` on code_needed. */
export type Refused = { refused: true; code: string; error: string; tries_left?: number | null; code_step?: CodeStep };

/** A refusal keeps the server's code and sentence. The screens say it in the
 *  waiter's language where the catalog has the code: MESITA-5762's
 *  checkout_limit (refusalText in src/i18n/words.ts, MESITA-5845). */
const refused = (data: Record<string, unknown>, fallback: string): Refused => {
  const code = typeof data.code === "string" ? data.code : "refused";
  const r: Refused = { refused: true, code, error: typeof data.error === "string" ? data.error : fallback };
  if (typeof data.tries_left === "number") r.tries_left = data.tries_left;
  if (typeof data.code_step === "string") r.code_step = data.code_step as CodeStep;
  return r;
};

async function call<T>(name: string, body: Record<string, unknown>, fallback: string): Promise<T | Refused | "failed"> {
  const { res, data } = await post(name, body);
  if (data?.ok) return data as unknown as T;
  if (!res || res.status >= 500 || !data) return "failed";
  return refused(data, fallback);
}

export type Staff = { place_id: string; staff_token: string };
const keyed = (s: Staff) => ({ place_id: s.place_id, staff_token: s.staff_token });

/** The staff key, from the guest's QR or a bill (MESITA-4833): the scan is
 *  the key (MESITA-5464); the waiter's code is checked on the bill
 *  (checkCode, MESITA-5773). 404 code_gone: the QR expired. */
export const signIn = (by: { token: string } | { bill_id: string }) =>
  call<{ place: { id: string; name: string | null }; staff_token: string }>("service-sign-in", by, "Couldn't open the bill. Try again.");

/** The 403 that asks for a new key (MESITA-5464): sign in again, silently, and retry. */
export const SCAN_NEEDED = "scan_needed";

// The staff key of one bill, in this tab only: nothing about the phone is
// remembered (MESITA-4827).
const keyOf = (billId: string) => `mesita.bill.${billId}`;
export function readBillStaff(billId: string): Staff | null {
  try {
    return JSON.parse(sessionStorage.getItem(keyOf(billId)) ?? "null") as Staff | null;
  } catch {
    return null;
  }
}
export function keepBillStaff(billId: string, staff: Staff | null) {
  try {
    if (staff) sessionStorage.setItem(keyOf(billId), JSON.stringify(staff));
    else sessionStorage.removeItem(keyOf(billId));
  } catch {
    // Private mode: the bill signs in again by its id.
  }
}

// What is typed and not sent yet, in this tab: a reload loses nothing (MESITA-4916).
const draftOf = (billId: string) => `mesita.bill-draft.${billId}`;
export function readBillDraft(billId: string): { bill: number; tip: number } | undefined {
  try {
    return (JSON.parse(sessionStorage.getItem(draftOf(billId)) ?? "null") as { bill: number; tip: number } | null) ?? undefined;
  } catch {
    return undefined;
  }
}
export function keepBillDraft(billId: string, draft: { bill: number; tip: number } | null) {
  try {
    if (draft) sessionStorage.setItem(draftOf(billId), JSON.stringify(draft));
    else sessionStorage.removeItem(draftOf(billId));
  } catch {
    // Private mode: a reload types it again.
  }
}

/** What is on the keypad, for the guest's screen (MESITA-4883). Display only:
 *  a lost one is nothing. It travels only as a `typing` Broadcast event on
 *  the bill's topic (MESITA-5812); the old typing door is
 *  retired (MESITA-5824), so off the topic the guest sees the bill once it
 *  is sent. */
export type Typing = { bill_cents: number; tip_cents: number; step: "bill" | "tip" };

export const openBill = (staff: Staff, by: { token: string } | { again_bill_id: string }) =>
  call<{ bill_id: string; server_time?: string }>("service-bill-open", { ...keyed(staff), ...by }, "Couldn't open the bill. Try again.");

export const sendBill = (staff: Staff, args: { bill_id: string; version: number; bill_cents: number; tip_cents: number }) =>
  call<{ version: number; deadline_at?: string | null; server_time?: string }>("service-bill-send", { ...keyed(staff), ...args }, "Couldn't send the bill. Try again.");

export const getBill = (staff: Staff, bill_id: string) => call<BillRead>("service-bill-get", { ...keyed(staff), bill_id }, "Couldn't read the bill.");

/** THE AWAY READ (MESITA-5940): the page is leaving the screen (a locked
 *  phone) with `bill_id` live. The server stamps the waiter seen and excuses
 *  their silence for its lock allowance; it ends nothing. Fire and forget:
 *  kept alive past the page, never retried. */
export function awayBill(staff: Staff, bill_id: string): void {
  void post("service-bill-get", { ...keyed(staff), bill_id, away: true }, { keepalive: true });
}

/** The waiter's side of the handshake (MESITA-4889): `paid` when the guest
 *  already paid, `ready` when not. */
export const receiveBill = (staff: Staff, bill_id: string, version: number) =>
  call<{ outcome: string }>("service-bill-close", { ...keyed(staff), bill_id, action: "receive", version }, "Couldn't reach Mesita. Tap again.");
export const unreceiveBill = (staff: Staff, bill_id: string) =>
  call<{ outcome: string }>("service-bill-close", { ...keyed(staff), bill_id, action: "unreceive" }, "Couldn't reach Mesita. Tap again.");

/** The ✕ (MESITA-5236): ends the ticket for both sides in every live state.
 *  Always with the reason the waiter picked (MESITA-5808; the catalog's
 *  WAITER_CANCEL_REASONS, stored on the ticket, MESITA-5777) and, for
 *  "other", an optional note; a blank note is none. No cancel leaves this
 *  page without a reason. 409 paid | confirming | ended; 503 try_again reads
 *  as "failed". */
export type CancelWhy = { reason: WaiterCancelReason; note?: string | null };

/** The note as typed, cut at WAITER_CANCEL_NOTE_MAX characters counted as
 *  the server counts them (code points, MESITA-5938): an emoji is one, so a
 *  note the field takes is a note service-bill-close takes. */
export const clipNote = (text: string): string => {
  const chars = [...text];
  return chars.length > WAITER_CANCEL_NOTE_MAX ? chars.slice(0, WAITER_CANCEL_NOTE_MAX).join("") : text;
};
export const closeBill = (staff: Staff, bill_id: string, why: CancelWhy) => {
  const note = why.reason === "other" ? (why.note ?? "").replace(/\s+/g, " ").trim() : "";
  return call<{ outcome: string }>("service-bill-close", { ...keyed(staff), bill_id, action: "cancel", reason: why.reason, ...(note ? { note } : {}) }, "Couldn't reach Mesita. Tap again.");
};

/** The waiter's code on this bill (MESITA-5773, service-bill-code): the
 *  4 digits, sent once and kept nowhere. ok: the code's name. 409 wrong_code
 *  (+tries_left) | wrong_code_limit (the checkout ended) | no_codes | ended;
 *  404 not_available: the flag is off. */
export const checkCode = (staff: Staff, bill_id: string, code: string) =>
  call<{ outcome: string; code_step: "done"; waiter_name: string | null }>("service-bill-code", { ...keyed(staff), bill_id, code }, "That code didn't work. Check it and try again.");

/** MESITA-5960: the waiter's "Posted a Story" tick on a closed bill
 *  (service-bill-story). The guest showed a public Story tagging the place;
 *  the waiter is the check: only the phone that sent the bill, on a bill a
 *  waiter's code handled. ok: rewarded | already, with the bill's story.
 *  403 not_this_phone; 409 code_needed | not_paid | too_late | reward_off |
 *  currency_unsupported | already_today | no_room; 404 not_available: the
 *  flag is off. */
export const tickStory = (staff: Staff, bill_id: string) =>
  call<{ outcome: string; story: BillStory }>("service-bill-story", { ...keyed(staff), bill_id }, "Couldn't save the Story. Try again.");
