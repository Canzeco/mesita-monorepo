// State — two boxes (Pato, 2026-08-25 · Profile States + Enrichment Steps, 2026-10-13).
//
//   PROFILE STATES (6)  One box (docs/atlas/place-states.md, MESITA-3586):
//                 Building · Pulsing (Google active) · Rebuilding · Built ·
//                 Disabled · Deleted (GENERAL_STATE_FACTS), then Premier.
//   PLACE STATES  What the business decides (docs/atlas/place-states.md): Owned ·
//                 Stripe Account · Reservations · Credit Account · Pay Bill ·
//                 Vouchers. Words and calculation are
//                 @mesita/place-profile's place-states.ts, shared with
//                 Business › Admin (MESITA-3595).
//   PROFILE STATS (2)  their own box (MESITA-2735): Viewed · Liked — unique
//                 members from place_activity. No request count.
//                 Premier is a tier, not a bool — the paid
//                 `places.boost_tier`; see `premierTierChip`.
//                 The rest are bools (`true` / `false`). Disabled is the
//                 operator's off switch (places.status is not active):
//                 `true` is the warning.
//   ENRICHMENT STEPS (8)  their own box: 1. Details Enriched …
//                 8. Vectors Enriched, each a bool (called or not).
//                 Seed is Create-only and is not a step on this box.
//                 The stored key of function 8 stays `embedding`.
//
// Repeating the row name on the chip is redundant. Rebuilding is the live
// run; Built is last-completed — they are independent. There is ONE ladder
// (MESITA-2027): Create runs 0–8, the whole pipeline (MESITA-6926); Rebuild
// (flow id `enrich`) runs 1–8, one Render task per place, and its write
// stamps each step (MESITA-2420). Enrichment Steps prints the Rebuild pass
// only (1–8), each named "X Enriched". Seed stays step 0 in the ladder and
// off that box. Wire key `seeded` stays; the row existing IS the seed.
//
// A NOTE ON THE WORD `STEP`. These are the LADDER's steps — what an operator
// is told ran. The pipeline's own stages (S1…S8 inside the three Enricher
// EFs) are a different sequence and deliberately do not line up: Reviews is
// step 5 but its Apify scrape FIRES at S2 and is collected after S4, because
// it depends only on the place id and overlaps the rest. Stages are a
// schedule; steps are a report. Nothing matches on the S-number.
//
// Step 8 was renamed `semantic` → `embedding` (§8.4); stored blobs and event
// payloads may still say `semantic` — readers fold, never rewrite. A stored
// `pulse` (a subprocess of Details) or `menu` (operator input, not an
// Enricher step) is ignored on read, never folded.

/** The yes/no Profile States (docs/atlas/place-states.md, MESITA-3586), in the order the
 *  tables print them; Premier, a tier, prints after Built
 *  (premierTierChip). web-business's vocabulary lists the same, less Deleted.
 *  Stripe left this list for Place States (MESITA-3595), where it has
 *  docs/atlas/place-states.md's values (@mesita/place-profile's place-states.ts), so
 *  it is not a yes/no here.
 *
 *  MESITA-6926: Create runs the whole pipeline and a new place is hidden
 *  (places.status = "building") until its first build lands, so "Created"
 *  said nothing (every row is created) and left: Building is that hidden
 *  first build. Rebuilding is a live Rebuild run on a place already built
 *  (wire key `enriching`); Built is the last full build that landed (wire
 *  key `enriched`, `enriched_at` set). */
export const GENERAL_STATE_FACTS = [
  { key: "building", label: "Building" },
  { key: "pulsing", label: "Pulsing" },
  { key: "enriching", label: "Rebuilding" },
  { key: "enriched", label: "Built" },
  { key: "disabled", label: "Disabled" },
  { key: "deleted", label: "Deleted" },
] as const;

/** Premier tier chip: Premier is a tier, not a yes/no — `places.boost_tier`
 *  0 · 1 · 2 reads Off · Premier · Max, the words Mesita Business's chip
 *  reads (MESITA-7009; Max only for old Max days; never a multiplier,
 *  MESITA-6389). */
const BOOST_TIER_LABELS = ["Off", "Premier", "Max"] as const;

export function premierTierChip(tier: number | null | undefined): string {
  if (tier == null) return "?";
  return BOOST_TIER_LABELS[tier] ?? "?";
}

type GeneralStateKey = (typeof GENERAL_STATE_FACTS)[number]["key"];

/** Reviews states: whether each source resolved. Yes or no. Stars, snippets
 *  and follower counts are display, never a state. Google stays in the list
 *  so the three sources stay symmetric. */
export const REVIEW_STATE_FACTS = [
  { key: "google_found", label: "Google Found" },
  { key: "instagram_found", label: "Instagram Found" },
  { key: "facebook_found", label: "Facebook Found" },
] as const;

/** Facts where `true` is the problem: a Disabled place is switched off, a
 *  Building place is still hidden from guests. The tables draw them rose
 *  when true and green when false. */
export const BAD_WHEN_TRUE: ReadonlySet<GeneralStateKey> = new Set(["building", "disabled", "deleted"]);

/** EMPTY (Pato, 2026-09-08, decision: overturns MESITA-1608's "a free place
 *  and a place that doesn't take a not-yet-live rail are not defects"):
 *  "small ui details make them same color style, like red-green not gray"
 *  — every general-state false reads rose, no exceptions. Kept as a live
 *  (empty) map, not deleted, because StateCell's `falseTone` prop and the
 *  `?? "pending"` fallback at both call sites still read it. */
export const STATE_FACT_FALSE_TONE: Partial<Record<GeneralStateKey, "neutral">> = {};

export type CrenupFlow = "create" | "enrich";

export const CRENUP_STEPS = [
  { key: "seed", label: "Seed", n: 0, flows: ["create"] },
  { key: "details", label: "Details", n: 1, flows: ["create", "enrich"] },
  { key: "serp", label: "Serp", n: 2, flows: ["create", "enrich"] },
  { key: "links", label: "Links", n: 3, flows: ["create", "enrich"] },
  { key: "social", label: "Social", n: 4, flows: ["create", "enrich"] },
  { key: "reviews", label: "Reviews", n: 5, flows: ["create", "enrich"] },
  { key: "images", label: "Images", n: 6, flows: ["create", "enrich"] },
  { key: "description", label: "Description", n: 7, flows: ["create", "enrich"] },
  { key: "embedding", label: "Vectors", n: 8, flows: ["create", "enrich"] },
] as const;

/** True when Rebuild (flow id `enrich`) runs this function. Seed is the only
 *  step this rejects. */
export function stepEnriches(flows: readonly string[]): boolean {
  return flows.includes("enrich");
}

/** Which run shape a function belongs to. Shared functions are both. */
export function crenupFlowTag(flows: readonly string[]): string {
  const create = flows.includes("create");
  const enrich = flows.includes("enrich");
  if (create && enrich) return "Create + Rebuild";
  if (create) return "Create";
  return "Rebuild";
}
