// State — two boxes (Pato, 2026-08-25 · Profile States + Enrichment Steps, 2026-10-13).
//
//   PROFILE STATES  One box (web-admin's list, MESITA-6926):
//                 Building · Pulsing (Google active) · Rebuilding · Built ·
//                 Premier · Disabled. Building is places.status = building
//                 (bad when true); Rebuilding a live run (content_state =
//                 generating, wire key `enriching`); Built enriched_at set
//                 (wire key `enriched`).
//   PROFILE STATS (2)  their own box (MESITA-2735): Viewed · Liked — unique
//                 members from place_activity. No request count.
//                 Premier is a tier, not a bool — the paid
//                 `places.boost_tier`; see `premierTierChip`.
//                 The rest are bools (`true` / `false`). Disabled is the
//                 operator's off switch (places.status is not active):
//                 `true` is the warning.
//   PLACE STATES  What the business decides (MESITA-3588,
//                 docs/places/place-states.md): Owned · Stripe Account ·
//                 Reservations · Commerce account · Pay Bill · Vouchers
//                 (never "Mesita Credits": credits are the place's debt).
//                 Drawn by PlaceStateRows / place-states.ts.
//   ENRICHMENT STEPS (8)  their own box: 1. Details Enriched …
//                 8. Vectors Enriched, each a bool (called or not).
//                 Seed is Create-only and is not a step on this box.
//                 The stored key of function 8 stays `embedding`.
//
// Repeating the row name on the chip is redundant. Built is the
// last-completed build. There is ONE ladder (MESITA-2027): Create runs 0–8,
// the whole pipeline (MESITA-6926); Rebuild (flow id `enrich`) runs 1–8, one
// Render task per place, and its write stamps each step (MESITA-2420).
// Enrichment Steps prints the Rebuild pass only (1–8), each named
// "X Enriched". Seed stays step 0 in the ladder and off that box. Wire key
// `seeded` stays; the row existing IS the seed.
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

type StateBoolChip = "Yes" | "No" | "?" | "…";

/** Chip for a binary State fact. Loading and unknown stay distinct. */
export function stateBoolChip(
  value: boolean | "unknown" | "loading" | null | undefined,
): StateBoolChip {
  if (value === "loading") return "…";
  if (value === "unknown" || value == null) return "?";
  // Yes and No since MESITA-7539 (they read true and false before).
  return value ? "Yes" : "No";
}

/** Premier tier chip: Premier is a tier, not a yes/no — `places.boost_tier`
 *  0 · 1 · 2 reads Off · Premier · Max (Max only for old Max days; never a
 *  multiplier, MESITA-6389). */
const BOOST_TIER_LABELS = ["Off", "Premier", "Max"] as const;

export function premierTierChip(tier: number | null | undefined): string {
  if (tier == null) return "?";
  return BOOST_TIER_LABELS[tier] ?? "?";
}
