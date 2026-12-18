// Multiple Places' seven writes (MESITA-7363). One list, one action bar: every
// action is always offered, and a place that cannot take it is refused with
// the reason (MESITA-7408, Pato: "throw an error"). Premier is a filter, never a write: Mesita gives no
// Upgrade (MESITA-3937).

import type { PlaceWord } from "./list-rows";

/** Create fans out one call per Google Place ID. `enrich` (labelled
 *  Rebuild) starts the Render run that is the only writer of Enriched. */
export type CrenupAction =
  | "create"
  | "delete"
  | "list"
  | "unlist"
  | "enrich"
  | "google-update"
  | "reviews-update";

export const ACTION_LABEL: Record<CrenupAction, string> = {
  create: "Create",
  "google-update": "Fast Update",
  "reviews-update": "Deep Update",
  enrich: "Rebuild",
  list: "Enable",
  unlist: "Disable",
  delete: "Delete",
};

/** The bar's buttons, always all seven, in this order (MESITA-7408). */
export const ACTIONS: readonly CrenupAction[] = [
  "create",
  "google-update",
  "reviews-update",
  "enrich",
  "list",
  "unlist",
  "delete",
];

/** Why a place in this state cannot take the action, or null when it can.
 *  What only the server knows (an owner, a run already on it) stays its word. */
export function refusal(action: CrenupAction, word: PlaceWord): string | null {
  if (action === "create") {
    if (word === "Not on Mesita") return null;
    return word === "Deleted" ? "Was on Mesita and was deleted: it cannot be created again" : "Already on Mesita";
  }
  if (word === "Not on Mesita") return "Not on Mesita: create it first";
  if (word === "Deleted") return action === "delete" ? "Already deleted" : "Deleted";
  if (action === "enrich" && word === "Rebuilding") return "Already rebuilding";
  if (action === "list") {
    if (word === "Live" || word === "Rebuilding") return "Already enabled";
    if (word === "Closed") return "Closed: reopen it first";
    if (word === "Building") return "Still building";
  }
  if (action === "unlist") {
    if (word === "Disabled") return "Already disabled";
    if (word === "Closed" || word === "Building") return `${word}: guests do not see it`;
  }
  return null;
}

/** One press of a button: the first `max` places that can take the action,
 *  and every place that cannot, with why. `done` are the places this same
 *  action already took, so a long list moves on; once all are done it starts
 *  over. */
export function planRun<T extends { key: string }>(
  action: CrenupAction,
  rows: readonly T[],
  wordOf: (row: T) => PlaceWord,
  done: ReadonlySet<string>,
  max: number,
): { targets: T[]; refused: { row: T; why: string }[] } {
  const left = rows.filter((r) => !done.has(r.key));
  const targets: T[] = [];
  const refused: { row: T; why: string }[] = [];
  for (const row of left.length > 0 ? left : rows) {
    const why = refusal(action, wordOf(row));
    if (why) refused.push({ row, why });
    else if (targets.length < max) targets.push(row);
  }
  return { targets, refused };
}
