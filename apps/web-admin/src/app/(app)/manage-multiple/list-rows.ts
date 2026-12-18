// Multiple Places' one list (MESITA-7363). On Mesita, On Google and Paste IDs
// all make the same row: a place, the one state it is in, and what it has.

import type { ChipTone } from "@/components/admin-ui";
import type { PlaceLite, SearchResponse } from "@/lib/places-types";
import { PLACE_STATE_ROWS } from "@mesita/place-profile/lib/place-states";
import type { PlaceHit } from "./actions";
import { factOn, isClosed } from "./mesita-search-facts";
import { placeStateChips, STATE_FILTER_COLUMNS } from "./place-state-cells";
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

/** What a place on Mesita has, as one line: Premier, then the Place States
 *  that are on. A group whose read failed says so, never a silent no. */
export function hasLine(hit: PlaceHit): string {
  const chips = placeStateChips(hit);
  const on: string[] = PLACE_STATE_ROWS.filter((r) => chips[r.key].on).map((r) => r.label);
  if ((hit.boost_tier ?? 0) > 0) on.unshift("Premier");
  const unread = PLACE_STATE_ROWS.some((r) => chips[r.key].chip === "?");
  if (unread) on.push("the rest could not be read");
  const line = on.join(", ");
  return line ? line[0].toUpperCase() + line.slice(1) : "—";
}

// The filter: the one state, then every other fact with the values the loaded
// places hold. The state words already cover these five.
const IN_STATE_WORD = new Set(["building", "enriching", "disabled", "deleted", "closed"]);
const FACTS = STATE_FILTER_COLUMNS.filter((c) => !IN_STATE_WORD.has(c.key));
const WORD_ORDER: PlaceWord[] = ["Live", "Building", "Rebuilding", "Disabled", "Closed", "Deleted"];

export type FilterOption = { value: string; label: string; count: number };
export type FilterGroup = { label: string; options: FilterOption[] };

export function filterGroups(rows: readonly ListRow[]): FilterGroup[] {
  const states = WORD_ORDER.map((word) => ({
    value: `state|${word}`,
    label: word,
    count: rows.filter((r) => placeWord(r) === word).length,
  })).filter((o) => o.count > 0);
  const facts = (group: "Profile" | "Place") =>
    FACTS.filter((c) => c.group === group).flatMap((c) => {
      const counts = new Map<string, number>();
      for (const { hit } of rows) if (hit) counts.set(c.valueOf(hit), (counts.get(c.valueOf(hit)) ?? 0) + 1);
      return [...counts]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([v, count]) => ({ value: `${c.key}|${v}`, label: `${c.label}: ${v}`, count }));
    });
  return [
    { label: "State", options: states },
    { label: "Profile", options: facts("Profile") },
    { label: "Has", options: facts("Place") },
  ].filter((g) => g.options.length > 0);
}

/** Does a row pass the picked filter ("" = any) and the words typed? */
export function rowMatches(row: ListRow, filter: string, words: string): boolean {
  if (filter) {
    const cut = filter.indexOf("|");
    const key = filter.slice(0, cut);
    const value = filter.slice(cut + 1);
    if (key === "state") {
      if (placeWord(row) !== value) return false;
    } else {
      const column = FACTS.find((c) => c.key === key);
      if (!column || !row.hit || column.valueOf(row.hit) !== value) return false;
    }
  }
  const needle = words.trim().toLowerCase();
  return (
    !needle ||
    [row.name, row.hit?.google_name, row.address, row.hit?.category]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(needle)
  );
}

const csv = (lines: (string | null | undefined)[][]) =>
  lines.map((cells) => cells.map((c) => csvCell(c ?? "")).join(",")).join("\n");

export function listCsv(rows: readonly ListRow[]): string {
  return csv([
    ["place_id", "name", "address", "state", "has"],
    ...rows.map((r) => [r.googleId, r.name, r.address, placeWord(r), r.hit ? hasLine(r.hit) : ""]),
  ]);
}

/** Google results keep one line per search and place, duplicates included. */
export function googleCsv(result: SearchResponse): string {
  return csv([
    ["query", "place_id", "name", "address", "rating", "reviews", "in_mesita", "created_at", "updated_at"],
    ...result.queries.flatMap((q) =>
      q.places.map((p) => [
        q.query,
        p.id,
        p.displayName,
        p.formattedAddress,
        p.rating === null ? "" : String(p.rating),
        p.userRatingCount === null ? "" : String(p.userRatingCount),
        p.existsInMesita ? "yes" : "no",
        p.createdAt,
        p.updatedAt,
      ]),
    ),
  ]);
}
