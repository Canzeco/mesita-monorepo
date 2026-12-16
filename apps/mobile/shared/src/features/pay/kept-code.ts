import { secret } from "@/lib/storage";

import type { PayCode } from "./api";

// THE QR KEPT FOR NO SIGNAL (the deleted web guest app's keptCode, MESITA-6057): the last QR
// the server minted stays on this phone, sealed, so Pay Bill still shows it
// after a restart with no signal, until it expires. It is the signed-in
// guest's only: another guest signing in on this phone never sees it.

const KEPT_CODE = "mesita.pay.code";

/** The kept QR, if it is this owner's and has not expired. */
export function keptCodeFrom(raw: string | null, owner: string | null, now: number): PayCode | null {
  if (!raw || !owner) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (v.owner !== owner || typeof v.url !== "string" || typeof v.expiresAt !== "string") return null;
  const ends = Date.parse(v.expiresAt);
  return Number.isFinite(ends) && ends > now ? { url: v.url, expiresAt: v.expiresAt } : null;
}

export function readKeptCode(owner: string | null): Promise<PayCode | null> {
  if (!owner) return Promise.resolve(null);
  return secret
    .get(KEPT_CODE)
    .then((raw) => keptCodeFrom(raw, owner, Date.now()))
    .catch(() => null);
}

/** Kept for this owner; a failed write only means a restart mints again. */
export function writeKeptCode(owner: string | null, code: PayCode): void {
  if (!owner) return;
  void secret.set(KEPT_CODE, JSON.stringify({ owner, url: code.url, expiresAt: code.expiresAt })).catch(() => undefined);
}

export function dropKeptCode(): void {
  void Promise.resolve(secret.remove(KEPT_CODE)).catch(() => undefined);
}
