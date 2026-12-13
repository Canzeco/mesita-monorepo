// This phone's pairings (MESITA-6780). The place's owner pairs each waiter
// phone once from Mesita Business: the phone opens /pair/<token> and keeps
// the key service-phone-pair answers, one per place, in localStorage (it
// must survive the tab; nothing else about the phone is kept). Every
// sign-in (service-sign-in) carries the keys, and only a phone paired with
// the QR's place gets a waiter's key.

export type Pairing = { place_id: string; place_name: string | null; key: string; paired_at: string };

const STORE = "mesita.waiter-phones";
const KEY = /^[A-Za-z0-9_-]{43}$/;
const MAX = 20;

export function readPairings(): Pairing[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? "[]") as unknown;
    return Array.isArray(v) ? (v as Pairing[]).filter((p) => p && typeof p.place_id === "string" && KEY.test(p.key)) : [];
  } catch {
    return [];
  }
}

/** The keys a sign-in carries, newest first. */
export function phoneKeys(): string[] {
  return readPairings().map((p) => p.key).slice(0, MAX);
}

/** Keeps a pairing; a newer one for the same place replaces the older. */
export function keepPairing(p: Pairing): void {
  const rest = readPairings().filter((x) => x.place_id !== p.place_id);
  try {
    localStorage.setItem(STORE, JSON.stringify([p, ...rest].slice(0, MAX)));
  } catch {
    // Private mode: the pairing lasts as long as this page; pair again later.
  }
}

/** A name the owner recognises in Business: the phone's kind, from its browser. */
export function phoneLabel(ua: string): string {
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android phone";
  return "Waiter phone";
}
