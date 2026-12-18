// The rows of Multiple Places › Actions. A place Google found, one on Mesita
// and a pasted ID all make the same row: a place and its one state.

import type { ChipTone } from "@/components/admin-ui";
import type { PlaceLite } from "@/lib/places-types";
import type { PlaceHit } from "./actions";
import { factOn, isClosed } from "./mesita-search-facts";
import { csvCell } from "@/app/(app)/credit-lines/PlaceActions";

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
  | "Deleted"
  | "Closed"
  | "Building"
  | "Disabled"
  | "Rebuilding"
  | "Live";

export const STATE_TONE: Record<PlaceWord, ChipTone> = {
  "Not on Mesita": "neutral",
  "On Mesita": "neutral",
  Deleted: "danger",
  Closed: "danger",
  Building: "warning",
  Rebuilding: "warning",
  Disabled: "neutral",
  Live: "success",
};

/** The one word a place reads, the strongest first: a deleted place is never
 *  also Closed, a closed one never merely Disabled. */
export function placeWord(row: Pick<ListRow, "onMesita" | "hit">): PlaceWord {
  const { hit } = row;
  if (!hit) return row.onMesita ? "On Mesita" : "Not on Mesita";
  if (factOn(hit, "deleted") === true) return "Deleted";
  if (isClosed(hit) === true) return "Closed";
  if (factOn(hit, "building") === true) return "Building";
  if (factOn(hit, "disabled") === true) return "Disabled";
  if (factOn(hit, "enriching") === true) return "Rebuilding";
  return "Live";
}

const csv = (lines: (string | null | undefined)[][]) =>
  lines.map((cells) => cells.map((c) => csvCell(c ?? "")).join(",")).join("\n");

export function listCsv(rows: readonly ListRow[]): string {
  return csv([
    ["place_id", "name", "address", "state"],
    ...rows.map((r) => [r.googleId, r.name, r.address, placeWord(r)]),
  ]);
}
