// Multiple Places' seven writes (MESITA-7363). One list, one action bar: the
// bar offers Create for picked places Mesita lacks, and the rest for picked
// places it holds. Premier is a filter, never a write: Mesita gives no
// Upgrade (MESITA-3937).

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

/** What a place already on Mesita takes, in the bar's order. */
const ON_MESITA_ACTIONS: readonly CrenupAction[] = [
  "google-update",
  "reviews-update",
  "enrich",
  "list",
  "unlist",
  "delete",
];

/** The picked places one action writes: Create takes the ones Mesita lacks,
 *  everything else the ones it holds. */
export function targetsOf<T extends { onMesita: boolean }>(action: CrenupAction, picked: readonly T[]): T[] {
  return picked.filter((p) => p.onMesita === (action !== "create"));
}

/** The bar's buttons for what is picked. */
export function actionsFor(picked: readonly { onMesita: boolean }[]): CrenupAction[] {
  return [
    ...(picked.some((p) => !p.onMesita) ? (["create"] as const) : []),
    ...(picked.some((p) => p.onMesita) ? ON_MESITA_ACTIONS : []),
  ];
}
