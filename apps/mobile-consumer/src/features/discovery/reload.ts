import * as Crypto from "expo-crypto";

import {
  bumpSeen,
  HOME_SEEN_KEY,
  parseSeenCounts,
  recentSeen,
  SEEN_SHOWN,
  type SeenCounts,
} from "@/generated/shared/lib/home-seen";
import { plain } from "@/lib/storage";

import type { Point } from "./model";

/** `questionKey` of the question: lens and family (MESITA-5176). */
type ChipKey = string;

// A NEW FEED ON EVERY RELOAD (MESITA-5170), the web's rule on the phone.
//
// Each question (lens × family) holds one entry per reload: a seed, the seen
// list read when the seed was made, the point it was made at. Every rank of it sends the
// same entry, so a remount, a reconnect or a quick switch away returns the
// same order. A reload makes new entries: a cold start (this module is
// memory only), a pull-to-refresh (`dropAll`), a move past 300 m, or coming
// back to the app after 30 minutes. The server keeps nothing.

export type Entry = { seed: number; seen: string[]; point: Point; madeAt: number; counted: boolean };

/** A move past this makes a new seed, as on the web (`RESEED_KM`). */
export const RESEED_KM = 0.3;
/** Back after this long counts as a reload. */
export const ENTRY_TTL_MS = 30 * 60 * 1000;

const entries = new Map<ChipKey, Promise<Entry>>();
const madeAt = new Map<ChipKey, number>();
let writes: Promise<void> = Promise.resolve();

function drawSeed(): number {
  return Crypto.getRandomValues(new Uint32Array(1))[0] >>> 0;
}

function km(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

async function readCounts(): Promise<SeenCounts> {
  try {
    return parseSeenCounts(JSON.parse((await plain.get(HOME_SEEN_KEY)) ?? "{}"));
  } catch {
    return {};
  }
}

function make(chip: ChipKey, point: Point): Promise<Entry> {
  const now = Date.now();
  const seed = drawSeed();
  // Never rejects: a storage failure only costs this reload its seen list.
  const made = readCounts()
    .then((counts) => recentSeen(counts))
    .catch(() => [] as string[])
    .then((seen): Entry => ({ seed, seen, point, madeAt: now, counted: false }));
  entries.set(chip, made);
  madeAt.set(chip, now);
  return made;
}

/** The chip's entry for a rank from `point`: the held one while the guest
 *  stays within 300 m and it is younger than 30 minutes; else a new one.
 *  Single-flight: two ranks of one chip share one entry. */
export async function entryFor(chip: ChipKey, point: Point): Promise<Entry> {
  const cur = entries.get(chip);
  if (!cur) return make(chip, point);
  const entry = await cur;
  if (entries.get(chip) !== cur) return entryFor(chip, point);
  const stale = km(entry.point, point) > RESEED_KM || Date.now() - entry.madeAt >= ENTRY_TTL_MS;
  return stale ? make(chip, point) : entry;
}

/** A reload: every chip draws a new seed and reads its seen list again. */
export function dropAll(): void {
  entries.clear();
  madeAt.clear();
}

/** True when the chip's entry is old enough that coming back is a reload. */
export function isStale(chip: ChipKey): boolean {
  const at = madeAt.get(chip);
  return at !== undefined && Date.now() - at >= ENTRY_TTL_MS;
}

/** Count the first SEEN_SHOWN cards once per entry. Writes run one at a
 *  time, so two chips counting together lose nothing. */
export function noteShown(entry: Entry, order: readonly string[]): void {
  if (entry.counted) return;
  entry.counted = true;
  const ids = order.slice(0, SEEN_SHOWN);
  if (ids.length === 0) return;
  writes = writes
    .then(async () => {
      const counts = await readCounts();
      await plain.set(HOME_SEEN_KEY, JSON.stringify(bumpSeen(counts, ids)));
    })
    .catch(() => undefined);
}
