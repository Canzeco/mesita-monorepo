// HOME'S TWO QUESTIONS, EACH ITS OWN LIST (MESITA-4454, Discovery ranking
// v2). Nearby (chip `near`) and Popular (chip `all` and any family key) ask
// consumer-catalog-list their own `rankMode`; they do not share one pool
// (MESITA-4423 had Near read Top's). The Family mode is gone (MESITA-5181).
//
//   SEED   one per page load and mode (C2, DX-a), in memory only: a reload
//          draws a new feed (MESITA-4463, MESITA-5170, Pato: "after each new
//          RELOAD, a new feed must be generated. don't keep the feed in the
//          backend"). The server stores no order; every weave is reshuffled
//          and places this guest has not been shown lead the first screen. Within one load the shuffle holds when the
//          guest comes back to a mode. It is made at a point (M-a) and that
//          point is sent (`seedLat` / `seedLng`) until the guest moves more
//          than 300 m; then a new seed at the new point. GPS drift never
//          reorders the list.
//   POOL   each mode's ranked answer (`order`, `adIds`, `preShuffle`, the
//          cards filled so far), in this tab's memory for the session (H3):
//          going back to a mode paints it at once, no request.
//   CONFIG a rank answers the config row's `updatedAt` (DX-b); when it
//          differs from the one this tab last saw, every mode's pool and seed
//          are dropped, since every order was ranked under old numbers.
//
// Pure functions plus two small stores, React-free (lib/api/places.ts
// imports it and must stay server-safe); Home reads the pools through
// `subscribeModePools` with useSyncExternalStore.

import type { AreaOrigin, AreaPool, Place } from "@/lib/api/places";
import {
  bumpSeen,
  HOME_SEEN_KEY,
  parseSeenCounts,
  recentSeen,
  SEEN_SHOWN,
  type SeenCounts,
} from "@mesita/place-profile/lib/home-seen";
import { haversineKm } from "@/lib/utils";

/** The two questions Home asks (Nearby · Popular, MESITA-5176); a family
 *  narrows either. Family is gone (MESITA-5181). */
export type RankMode = "nearby" | "popular";

/** A Home chip's key → its mode (DX-c): `near` → nearby, anything else
 *  (`all`, a family key) → popular, what a family alone asks since
 *  MESITA-5181. Stored chip keys are never renamed.
 *  TWIN of `rankModeForChip` in
 *  supabase/supabase/functions/_shared/discovery/pipeline-signals.ts (this app cannot
 *  import _shared; `catalog-modes.test.ts` pins the two bodies equal). */
export function rankModeForChip(key: string): RankMode {
  if (key === "near") return "nearby";
  return "popular";
}

/** One cache slot per question: the mode, and the family when one is
 *  chosen. Since MESITA-5176 a family is asked under Nearby or Popular (the
 *  top bar), so Nearby · Tacos and Popular · Tacos are two lists. */
export function modeKey(rankMode: RankMode, familyKeys: readonly string[]): string {
  return familyKeys.length > 0 ? `${rankMode}:${familyKeys.join(",")}` : rankMode;
}

/** A move past this re-seeds the mode (C2): a new seed at the new point. */
export const RESEED_KM = 0.3;

/** The seed a mode ranks with and the point it was made at. */
export type SeedRecord = { seed: number; point: AreaOrigin | null };

type StoredSeed = { seed: number; lat: number | null; lng: number | null };
type Stored = {
  /** The config `updatedAt` this tab last saw; undefined = none yet. */
  updatedAt?: string | null;
  seeds: Record<string, StoredSeed>;
};

// Memory only (MESITA-4463): nothing survives a reload, so every page load
// shuffles anew. The `mesita.catalog-modes.v1` sessionStorage key a build
// before 2026-11-19 wrote is never read again.
let mem: Stored | null = null;

function load(): Stored {
  if (!mem) mem = { seeds: {} };
  return mem;
}

/** A uint32 for the shuffle (DX-a; 0 is valid). */
export function drawSeed(): number {
  try {
    return crypto.getRandomValues(new Uint32Array(1))[0] >>> 0;
  } catch {
    return Math.floor(Math.random() * 0x100000000) >>> 0;
  }
}

function pointOf(s: StoredSeed): AreaOrigin | null {
  return s.lat !== null && s.lng !== null ? { lat: s.lat, lng: s.lng } : null;
}

/** The seed this mode ranks with from `here` (C2, M-a): the stored one while
 *  the guest stays within 300 m of its point (or has no point now); a seed
 *  made with no point takes the first point that arrives; none yet, or a
 *  move past 300 m, draws a new one at `here`. Writes what it decides. */
export function seedFor(
  key: string,
  here: AreaOrigin | null,
  draw: () => number = drawSeed,
): SeedRecord {
  const s = load();
  const cur = s.seeds[key];
  if (cur) {
    const point = pointOf(cur);
    if (point === null && here === null) return { seed: cur.seed, point: null };
    if (point !== null && here === null) return { seed: cur.seed, point };
    if (point !== null && here !== null) {
      if (haversineKm(point.lat, point.lng, here.lat, here.lng) <= RESEED_KM) {
        return { seed: cur.seed, point };
      }
    } else if (point === null && here !== null) {
      s.seeds[key] = { seed: cur.seed, lat: here.lat, lng: here.lng };
      return { seed: cur.seed, point: { lat: here.lat, lng: here.lng } };
    }
  }
  const next: SeedRecord = {
    seed: draw() >>> 0,
    point: here ? { lat: here.lat, lng: here.lng } : null,
  };
  s.seeds[key] = { seed: next.seed, lat: next.point?.lat ?? null, lng: next.point?.lng ?? null };
  return next;
}

/** A PULL AT THE TOP IS A RELOAD (Pato, 2026-11-30, MESITA-5351: "if I am
 *  exploring places and I scroll to the top, reload feed"): the mode forgets
 *  its seed, so its next rank draws a new one, reads the seen list again and
 *  puts unseen places first (MESITA-5170). The pool stays, so the old cards
 *  hold the screen until the new rank lands. */
export function reseedMode(key: string): void {
  delete load().seeds[key];
}

// ── Pools: memory only, one per guest × mode ───────────────────────────

type PoolEntry = { seed: number; point: AreaOrigin | null; pool: AreaPool };
const pools = new Map<string, PoolEntry>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

function slot(guest: string, key: string): string {
  return `${guest}|${key}`;
}

function samePoint(a: AreaOrigin | null, b: AreaOrigin | null): boolean {
  if (a === null || b === null) return a === b;
  return a.lat === b.lat && a.lng === b.lng;
}

/** The mode's pool, whatever seed it was ranked with (what Home paints). */
export function readModePool(guest: string, key: string): AreaPool | null {
  return pools.get(slot(guest, key))?.pool ?? null;
}

/** The mode's pool only when it was ranked with `rec` (else re-rank). */
export function modePoolFor(guest: string, key: string, rec: SeedRecord): AreaPool | null {
  const hit = pools.get(slot(guest, key));
  return hit && hit.seed === rec.seed && samePoint(hit.point, rec.point) ? hit.pool : null;
}

/** A rank's answer for a mode (DX-b): when its config `updatedAt` differs
 *  from the one this tab saw last, every mode's pool and seed are dropped
 *  first; then this mode keeps `rec` and `pool`. True when it dropped. */
export function acceptRank(
  guest: string,
  key: string,
  rec: SeedRecord,
  pool: AreaPool,
  updatedAt: string | null | undefined,
): boolean {
  const s = load();
  let dropped = false;
  if (updatedAt !== undefined) {
    if (s.updatedAt !== undefined && s.updatedAt !== updatedAt) {
      s.seeds = {};
      pools.clear();
      dropped = true;
    }
    s.updatedAt = updatedAt;
  }
  s.seeds[key] = { seed: rec.seed, lat: rec.point?.lat ?? null, lng: rec.point?.lng ?? null };
  pools.set(slot(guest, key), { seed: rec.seed, point: rec.point, pool });
  emit();
  return dropped;
}

/** Change a mode's kept pool in place (a fill landing). */
export function updateModePool(
  guest: string,
  key: string,
  fn: (cur: AreaPool) => AreaPool,
): void {
  const k = slot(guest, key);
  const hit = pools.get(k);
  if (!hit) return;
  const next = fn(hit.pool);
  if (next === hit.pool) return;
  pools.set(k, { ...hit, pool: next });
  emit();
}

/** Forget a mode's pool: the next look ranks again (a run of empty fills
 *  means the order went stale, MESITA-3057). The seed stays. */
export function dropModePool(guest: string, key: string): void {
  if (pools.delete(slot(guest, key))) emit();
}

/** A paid voucher leaves every Home pool at once (MESITA-4209). The pool is
 *  this tab's memory, so a buy would keep the offer on the card until the
 *  next rank. Drops those voucher keys from that place's `offers.sell` in
 *  every guest's pools; an empty sell removes the box. The order stays. */
export function dropBoughtOffers(placeId: string, vouchers: readonly string[]): void {
  if (!placeId || vouchers.length === 0) return;
  const drop = new Set(vouchers);
  let changed = false;
  for (const [key, hit] of pools) {
    let touched = false;
    const places = hit.pool.places.map((place) => {
      const sell = place.offers?.sell;
      if (place.id !== placeId || !sell || sell.length === 0) return place;
      const next = sell.filter((v) => !drop.has(v));
      if (next.length === sell.length) return place;
      touched = true;
      return { ...place, offers: next.length > 0 ? { ...place.offers, sell: next } : null };
    });
    if (!touched) continue;
    pools.set(key, { ...hit, pool: { ...hit.pool, places } });
    changed = true;
  }
  if (changed) emit();
}

/** Listen for any pool change (Home's useSyncExternalStore). */
export function subscribeModePools(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Tests only: forget every seed and pool (what a reload does). */
export function resetCatalogModes(): void {
  mem = null;
  pools.clear();
}

// ── The "Ad" mark (H4, M-d, M-7) ────────────────────────────────────────

/** A row wears "Ad" only when it sits in an ad slot: its id is in the rank's
 *  `adIds` (Home), or, with no rank list, the place itself says `ad: true`
 *  (a Map pin). A Premier place in an organic slot wears its seal only. */
export function isAdPlace(
  place: Pick<Place, "id" | "ad">,
  adIds?: ReadonlySet<string> | null,
): boolean {
  if (adIds) return adIds.has(place.id);
  return place.ad === true;
}

/** The ad-slot ids a rank answered (M-d, DX-h): a two-lane answer
 *  (`lanes: true`) without a valid `adIds` is refused (no ads, an error
 *  logged); an older answer without one has none. */
export function readRankAdIds(data: { lanes?: unknown; adIds?: unknown }): {
  adIds: string[];
  refused: boolean;
} {
  const ok = Array.isArray(data.adIds) && data.adIds.every((id) => typeof id === "string");
  if (ok) return { adIds: [...new Set(data.adIds as string[])], refused: false };
  return { adIds: [], refused: data.lanes === true };
}

// ── Seen memory (MESITA-4459, MESITA-5170) ──────────────────────────────
// The rules are shared with the phone (`@mesita/place-profile/lib/home-seen`).
// The counts live in localStorage; each mode's seen list is read ONCE when its
// seed is made and held with it, so a same-seed re-rank (a config change, a
// dropped pool, a retry) sends the same list and returns the same page 1.

export { bumpSeen, oftenSeen, recentSeen, SEEN_OFTEN } from "@mesita/place-profile/lib/home-seen";

function readSeenCounts(): SeenCounts {
  if (typeof localStorage === "undefined") return {};
  try {
    return parseSeenCounts(JSON.parse(localStorage.getItem(HOME_SEEN_KEY) ?? "{}"));
  } catch {
    return {};
  }
}

/** mode key → the seed its seen list was read for, the list, and whether
 *  that seed's first page was counted. Memory only, like the seeds. */
const seenHeld = new Map<string, { seed: number; ids: string[]; counted: boolean }>();

/** Forget the seen-history (stored counts and the lists held per seed): the
 *  next account on this browser starts with an empty one (MESITA-6079). */
export function clearHomeSeenLocal(): void {
  seenHeld.clear();
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(HOME_SEEN_KEY);
  } catch {
    /* best effort */
  }
}

/** The seen list to send with this mode's rank: read once per seed. */
export function seenForRank(key: string, seed: number): string[] {
  const held = seenHeld.get(key);
  if (held && held.seed === seed) return held.ids;
  const ids = recentSeen(readSeenCounts());
  seenHeld.set(key, { seed, ids, counted: false });
  return ids;
}

/** Count the first SEEN_SHOWN cards of page 1, once per seed. */
export function noteHomeSeen(key: string, seed: number, order: readonly string[]): void {
  const held = seenHeld.get(key);
  if (held && held.seed === seed && held.counted) return;
  if (held && held.seed === seed) held.counted = true;
  const ids = order.slice(0, SEEN_SHOWN);
  if (typeof localStorage === "undefined" || ids.length === 0) return;
  try {
    localStorage.setItem(HOME_SEEN_KEY, JSON.stringify(bumpSeen(readSeenCounts(), ids)));
  } catch {
    // A full store only costs the next reload its new places.
  }
}

/** "1st", "2nd", "3rd", "4th" … for the temporary score label (H1). */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}
