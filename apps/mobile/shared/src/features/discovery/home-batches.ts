import type { CatalogRank } from "./api";
import { PAGE, roundAt, type CatalogPlace } from "./model";

// Where Home's banner closes a batch (screens/home-screen.tsx).

/** Each ranked id's batch round, once per rank (MESITA-5429). */
export function roundsOf(rank: CatalogRank | null): Map<string, number> {
  const rounds = new Map<string, number>();
  if (!rank || rank.weaves.length === 0) return rounds;
  rank.order.forEach((id, at) => {
    const round = roundAt(at, rank.weaves);
    if (round !== null && !rounds.has(id)) rounds.set(id, round);
  });
  return rounds;
}

export const NO_PROMOS: ReadonlySet<number> = new Set();

/** The rows that close a batch, each followed by the banner. */
export function promosOf(
  rank: CatalogRank,
  rounds: ReadonlyMap<string, number>,
  places: readonly CatalogPlace[],
  more: boolean,
): Set<number> {
  const promos = new Set<number>();
  for (let i = 0; i < places.length; i++) {
    if (closesBatch(rank, rounds, places, i, more)) promos.add(i);
  }
  return promos;
}

/** Whether row `i` closes a batch round (MESITA-5429, the web's
 *  closesBatch): the next row sits in a later round, or it is the last row
 *  loaded. An older EF with no rounds: every PAGE rows, and the last row
 *  once nothing is left. */
export function closesBatch(
  rank: CatalogRank,
  rounds: ReadonlyMap<string, number>,
  places: readonly CatalogPlace[],
  i: number,
  more: boolean,
): boolean {
  const woven = rank.weaves.length > 0;
  if (i + 1 === places.length) return !more || woven;
  if (!woven) return (i + 1) % PAGE === 0;
  const here = rounds.get(places[i].id);
  const next = rounds.get(places[i + 1].id);
  return here !== undefined && next !== undefined && here !== next;
}
