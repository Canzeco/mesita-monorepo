// Multiple Places' seven writes (MESITA-7363). One list, one action bar: every
// action is always offered, and a place that cannot take it is refused with
// the reason (MESITA-7408, Pato: "throw an error"). Premier is a filter, never a write: Mesita gives no
// Upgrade (MESITA-3937).

import { BUILD_RUNNING, PLACE_VERB, PLACE_WORD } from "@mesita/place-profile/lib/place-boxes";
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
  // Show and Hide: what they do to the Place state (MESITA-7698). The action
  // keys and the Edge Function keep `list` and `unlist`.
  list: PLACE_VERB.show.label,
  unlist: PLACE_VERB.hide.label,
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
    return word === PLACE_WORD.deleted ? "Was on Mesita and was deleted: it cannot be created again" : "Already on Mesita";
  }
  if (word === "Not on Mesita") return "Not on Mesita: create it first";
  if (word === PLACE_WORD.deleted) return action === "delete" ? "Already deleted" : PLACE_WORD.deleted;
  if (action === "enrich" && word === BUILD_RUNNING) return "A build is already running";
  if (action === "list") {
    if (word === PLACE_WORD.live || word === BUILD_RUNNING) return "Already live";
    if (word === "Closed") return "Closed: reopen it first";
    if (word === PLACE_WORD.new) return "Still new: its first build runs";
  }
  if (action === "unlist") {
    if (word === PLACE_WORD.hidden) return "Already hidden";
    if (word === "Closed" || word === PLACE_WORD.new) return `${word}: guests do not see it`;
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
