// The rows of Multiple Places › Actions. A place Google found, one on Mesita
// and a pasted ID all make the same row: a place and its one state.

import type { ChipTone } from "@/components/admin-ui";
import { BUILD_RUNNING, PLACE_WORD } from "@mesita/place-profile/lib/place-boxes";
import type { PlaceLite } from "@/lib/places-types";
import type { PlaceHit } from "./actions";
import { factOn, isClosed } from "./mesita-search-facts";
import { csvCell } from "@/app/(app)/credit-lines/PlaceStatement";

export type ListRow = {
  key: string;
  /** Every write goes by Google Place ID; a place without one cannot be picked. */
  googleId: string | null;
  name: string;
  address: string | null;
  onMesita: boolean;
  /** Null when Mesita lacks the place, or holds it and its read failed. */
  hit: PlaceHit | null;
  /** Google's rating line, on Google results only. */
  rating: string | null;
};

export function mesitaRow(hit: PlaceHit): ListRow {
  return {
    key: hit.google_place_id ?? hit.id,
    googleId: hit.google_place_id,
    name: hit.name || hit.google_name || "(no name)",
    address: hit.address,
    onMesita: true,
    hit,
    rating: null,
  };
}

export function googleRow(p: PlaceLite, hit: PlaceHit | null): ListRow {
  const reviews = p.userRatingCount;
  return {
    key: p.id,
    googleId: p.id,
    name: hit?.name || p.displayName || "(no name)",
    address: p.formattedAddress || null,
    onMesita: hit !== null || p.existsInMesita,
    hit,
    rating:
      p.rating === null && reviews === null
        ? "No rating yet"
        : [p.rating?.toFixed(1), reviews === null ? null : `${reviews.toLocaleString("en-US")} ${reviews === 1 ? "review" : "reviews"}`]
            .filter(Boolean)
            .join(" · "),
  };
}

/** A pasted ID Mesita lacks: nothing but the ID is known, and asking Google
 *  for its name is a paid call. */
export function pastedRow(googleId: string, hit: PlaceHit | null): ListRow {
  return hit
    ? { ...mesitaRow(hit), key: googleId, googleId }
    : { key: googleId, googleId, name: googleId, address: null, onMesita: false, hit: null, rating: null };
}

export type PlaceWord =
  | "Not on Mesita"
  | "On Mesita"
  | typeof PLACE_WORD.deleted
  | "Closed"
  | typeof PLACE_WORD.new
  | typeof PLACE_WORD.hidden
  | typeof BUILD_RUNNING
  | typeof PLACE_WORD.live;

export const STATE_TONE: Record<PlaceWord, ChipTone> = {
  "Not on Mesita": "neutral",
  "On Mesita": "neutral",
  [PLACE_WORD.deleted]: "danger",
  Closed: "danger",
  [PLACE_WORD.new]: "warning",
  [BUILD_RUNNING]: "warning",
  [PLACE_WORD.hidden]: "neutral",
  [PLACE_WORD.live]: "success",
};

/** The one word a place reads, the strongest first: a deleted place is never
 *  also Closed, a closed one never merely Hidden. The words are Mesita
 *  Business's (place-boxes.ts, MESITA-7698); Closed is this console's own,
 *  because only its read carries Mesita's closure stamp, and Business reads
 *  such a place Hidden. */
export function placeWord(row: Pick<ListRow, "onMesita" | "hit">): PlaceWord {
  const { hit } = row;
  if (!hit) return row.onMesita ? "On Mesita" : "Not on Mesita";
  if (factOn(hit, "deleted") === true) return PLACE_WORD.deleted;
  if (isClosed(hit) === true) return "Closed";
  if (factOn(hit, "building") === true) return PLACE_WORD.new;
  if (factOn(hit, "disabled") === true) return PLACE_WORD.hidden;
  if (factOn(hit, "enriching") === true) return BUILD_RUNNING;
  return PLACE_WORD.live;
}

const csv = (lines: (string | null | undefined)[][]) =>
  lines.map((cells) => cells.map((c) => csvCell(c ?? "")).join(",")).join("\n");

export function listCsv(rows: readonly ListRow[]): string {
  return csv([
    ["place_id", "name", "address", "state"],
    ...rows.map((r) => [r.googleId, r.name, r.address, placeWord(r)]),
  ]);
}
