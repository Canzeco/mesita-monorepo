import * as Crypto from "expo-crypto";
import { useSyncExternalStore } from "react";

import {
  SIGN_INTENT_TTL_MS,
  type SignGateReason,
  type SignIntent,
} from "@/generated/shared/lib/anonymous-gate";

// THE "SIGN IN TO …" CARD'S STATE (MESITA-5511, the web's lib/anonymous.ts,
// MESITA-4246 and MESITA-4288). A gated tap or a gated call asks here; the
// card (features/auth's SignGate) reads it, and only its Sign in goes to
// sign-in, carrying where the visitor stood and a pending Save.

/** One pending ask. `path` null: return to the screen the card opened on. */
export type SignGate = { path: string | null; intent: SignIntent | null; reason: SignGateReason };

let gate: SignGate | null = null;
const listeners = new Set<() => void>();

function set(next: SignGate | null): void {
  gate = next;
  listeners.forEach((listen) => listen());
}

function subscribe(listen: () => void): () => void {
  listeners.add(listen);
  return () => void listeners.delete(listen);
}

export function currentSignGate(): SignGate | null {
  return gate;
}

export function useSignGate(): SignGate | null {
  return useSyncExternalStore(subscribe, currentSignGate, currentSignGate);
}

/** What a phone address is for: the card's headline (the web's signActionFromNext). */
export function reasonOf(path: string | null): SignGateReason {
  const bare = (path ?? "").split(/[?#]/)[0];
  if (bare.startsWith("/pay/gift/")) return "gift";
  if (bare === "/pay" || bare.startsWith("/pay/")) return "pay";
  if (bare.startsWith("/reserve/")) return "reserve";
  if (/^\/place\/[^/]+\/offers$/.test(bare) || bare.startsWith("/wallet/place/")) return "offers";
  if (bare.startsWith("/social/")) return "social";
  if (bare.startsWith("/place/")) return "place";
  return "plain";
}

/** Ask the visitor to sign in for `path` (null: where they stand). */
export function openSignGate(path: string | null, intent: SignIntent | null = null): void {
  set({ path, intent, reason: intent?.kind === "save" ? "save" : reasonOf(path) });
}

export function closeSignGate(): void {
  set(null);
}

// AN ACCOUNT MID-ONBOARDING IS ANONYMOUS (MESITA-5522, the web's viewer):
// it holds a session, but its calls go through the same table as a guest's.
let incomplete = false;

export function setAccountIncomplete(value: boolean): void {
  incomplete = value;
}

export function accountIncomplete(): boolean {
  return incomplete;
}

// THE VISITOR'S SESSION ID (MESITA-5525, the web's anonymousSessionId,
// MESITA-5524): random, made here, kept for this launch. It rides a
// signed-out view so Business Views can tell one visitor from another
// ("Anonymous user · 4F2A91"). It names nobody and no account is made for it.
let anonymousId: string | null = null;

export function anonymousSessionId(): string {
  anonymousId ??= Crypto.randomUUID();
  return anonymousId;
}

// THE PENDING ACTION, finished once the visitor is back signed in. In memory
// only: one use, 30 minutes, never in a link (the web's E5).
let pending: { intent: SignIntent; at: number } | null = null;

export function keepSignIntent(intent: SignIntent | null): void {
  pending = intent ? { intent, at: Date.now() } : null;
}

export function takeSignIntent(): SignIntent | null {
  const kept = pending;
  pending = null;
  if (!kept || Date.now() - kept.at > SIGN_INTENT_TTL_MS) return null;
  return kept.intent;
}
