// The pay code's keys and what a Pay Bill door reads from its body
// (MESITA-4823, MESITA-5464).

import { sha256Hex } from "../core/hash.ts";
import { MAX_PAYMENT_INPUT_CENTS } from "../wallet/money.ts";
import { isUuid } from "../places/place-id.ts";
import { isProofToken, mintProofToken, payCodeUrl } from "./proof.ts";

// ── Keys ────────────────────────────────────────────────────────────────────

export const hashPayCode = (token: string) => sha256Hex(`pay-code:${token}`);

export function mintPayCode() {
  const token = mintProofToken();
  return { token, url: payCodeUrl(token) };
}

// ── Reading what arrives ────────────────────────────────────────────────────

type OpenBy = { kind: "token"; token: string } | { kind: "again"; billId: string };

export function readOpenBy(b: Record<string, unknown>): OpenBy | null {
  if (b.again_bill_id !== undefined) return isUuid(b.again_bill_id) ? { kind: "again", billId: b.again_bill_id } : null;
  return isProofToken(b.token) ? { kind: "token", token: b.token } : null;
}

/** What the waiter scanned: the guest's QR, or a bill it opened (MESITA-5464). */
export function readSignInBy(b: Record<string, unknown>): { kind: "token"; token: string } | { kind: "bill"; billId: string } | null {
  if (b.bill_id !== undefined) return isUuid(b.bill_id) ? { kind: "bill", billId: b.bill_id } : null;
  return isProofToken(b.token) ? { kind: "token", token: b.token } : null;
}

/** The guest's answer to a bill (consumer-bill-answer), or its refusal.
 *  NO CARD PAYS A BILL (MESITA-8096): a card, or `other_way` from a phone that
 *  thinks one is charging, is card_off and nothing is charged. Pure. */
export function readBillAnswer(b: Record<string, unknown>):
  | { ok: true; billId: string; action: "accept" | "decline" | "not_mine" | "cancel"; version: unknown; useCredits: boolean; maxCreditCents: number | null }
  | { ok: false; status: 400 | 409; code: string; error: string } {
  const { bill_id: billId, action, version, tender, use_credits: useCredits, max_credit_cents: maxCredit } = b;
  if (isUuid(billId) && (action === "other_way" || tender === "card")) {
    return { ok: false, status: 409, code: "card_off", error: "This place takes the bill at the table. Pay there." };
  }
  if (
    !isUuid(billId) || (action !== "accept" && action !== "decline" && action !== "not_mine" && action !== "cancel") ||
    ((action === "accept" || action === "decline") && !Number.isInteger(version)) ||
    (useCredits !== undefined && useCredits !== null && typeof useCredits !== "boolean") ||
    (maxCredit !== undefined && maxCredit !== null && readCents(maxCredit, 0) === null) ||
    (tender !== undefined && tender !== null)
  ) {
    return { ok: false, status: 400, code: "bad_request", error: "That is not an answer to a bill" };
  }
  return { ok: true, billId, action, version, useCredits: useCredits !== false, maxCreditCents: readCents(maxCredit, 0) };
}

export function readCents(v: unknown, min: number): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= MAX_PAYMENT_INPUT_CENTS ? v : null;
}
