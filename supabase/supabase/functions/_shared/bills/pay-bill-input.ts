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

export function readCents(v: unknown, min: number): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= MAX_PAYMENT_INPUT_CENTS ? v : null;
}
