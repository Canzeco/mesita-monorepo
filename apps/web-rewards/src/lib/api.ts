import type { Answered, Here, PayRead } from "./bill";
import type { CardAnswer } from "./card";
import type { Missing } from "./enter";

// The page's calls to its own server. A lost answer is `null` or "failed",
// never a throw.

export type Outcome = { outcome: "joined" | "closed" | "none" | "failed" | "ask" | "refused"; missing?: Missing[]; field?: Missing | "instagram"; signedIn?: boolean; phoneOnly?: boolean };

const WAIT_MS = 25_000;

async function send<T>(path: string, body: Record<string, unknown>): Promise<T | null> {
  try {
    const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(WAIT_MS) });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

const enterBy = async (path: string, body: Record<string, unknown>): Promise<Outcome> => (await send<Outcome>(path, body)) ?? { outcome: "failed" };

export const getCard = (place: string) => enterBy("/api/join", { place });
export const sendDetails = (place: string, d: { first_name?: string; birth_year?: number; instagram?: string }) => enterBy("/api/details", { place, ...d });
export const sendSession = (place: string, s: { access_token: string; refresh_token: string }) => enterBy("/api/session", { place, ...s });
export const leaveCard = (place: string) => send<{ ok: boolean }>("/api/leave", { place });
export const signOut = (place: string) => send<{ ok: boolean }>("/api/signout", { place });

/** Google's address to go to, or null. */
export async function googleUrl(place: string, link: boolean): Promise<string | null> {
  const r = await send<{ ok: boolean; url?: string }>("/api/google", { place, link });
  return r?.ok && r.url ? r.url : null;
}

/** Null when no card came back: no connection, or a fault. */
export async function readCardAgain(place: string): Promise<CardAnswer | null> {
  try {
    const res = await fetch(`/api/card?place=${place}`, { cache: "no-store", signal: AbortSignal.timeout(WAIT_MS) });
    if (!res.ok) return null;
    const a = (await res.json()) as CardAnswer;
    return a.read.kind === "failed" ? null : a;
  } catch {
    return null;
  }
}

export const readHereAgain = (place: string) => send<Here>("/api/here", { place });
export const readPayAgain = (place: string, ask: { mint: boolean; bill: string | null }) => send<PayRead>("/api/pay", { place, ...ask });

/** The page is leaving with a bill open. It outlives the page; nothing waits. */
export function leavePay(place: string, bill: string, atTable: boolean): void {
  void fetch("/api/pay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ place, bill, away: true, at_table: atTable }), keepalive: true }).catch(() => undefined);
}

export type BillAnswer = { action: "accept"; version: number; use_credits: boolean } | { action: "decline"; version: number } | { action: "not_mine" | "cancel" };
export const answerBill = async (place: string, bill: string, a: BillAnswer): Promise<Answered> =>
  (await send<Answered>("/api/pay/answer", { place, bill, ...a })) ?? { ok: false, code: null, lost: true };
