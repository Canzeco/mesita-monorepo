// State — two boxes (Pato, 2026-08-25 · Profile States + Enrichment Steps, 2026-10-13).
//
//   PROFILE STATES  One box (Pato, 2026-10-13, MESITA-2176; Requested
//                 dropped MESITA-2735 / discovery overhaul uc1b; Selected
//                 died MESITA-2925; renamed MESITA-6926, web-admin's list):
//                 Building · Pulsing (Google active) · Rebuilding · Built ·
//                 Premier · Disabled. Building is places.state = building
//                 (bad when true); Rebuilding a live run (content_state =
//                 generating, wire key `enriching`); Built enriched_at set
//                 (wire key `enriched`).
//   PROFILE STATS (2)  their own box (MESITA-2735): Viewed · Liked — unique
//                 members from place_activity. No request count.
//                 Premier (MESITA-2925, was Boost) is a tier, not a bool —
//                 the paid `places.boost_tier`; see `premierTierChip`.
//                 All are bools (`true` / `false`). Disabled is the
//                 operator's off switch (places.state is not active), the
//                 old Listed turned over: `true` is the warning.
//
//                 The MVP First Stage cut the commercial facts: Verified
//                 (MESITA-2106), then Owned · Partnered · Rewards · Mesita
//                 Pay · Mesita Credits (MESITA-2115). Nobody holds, proves,
//                 pays or redeems yet.
//                 They came back as PLACE STATES (MESITA-3588, docs/atlas/place-states.md):
//                 what the business decides — Owned ·
//                 Stripe Account · Reservations · Cash Payments ·
//                 Mesita Payments · Mesita Prepayments, with
//                 Loyalty Cards (never "Mesita Credits": credits are the
//                 place's debt). Drawn by PlaceStatesCard / place-states.ts.
//   ENRICHMENT STEPS (8)  their own box: 1. Details Enriched …
//                 8. Vectors Enriched, each a bool (called or not).
//                 Seed is Create-only and is not a step on this box.
//                 Details, Description and Vectors also run on Create;
//                 the "Enriched" suffix is the Enrich pass of that function.
//                 The stored key of function 8 stays `embedding`.
//
// Repeating the row name on the chip is redundant. Built is the
// last-completed build. Since MESITA-2027 there
// is ONE ladder: Create runs 0, 1, 7, 8; Enrich runs 1–8 (one Enrich,
// MESITA-2799), one Render task per place, and its write stamps each
// step (MESITA-2420). Enrichment Steps prints the Enrich pass only (1–8),
// each named "X Enriched". Seed stays step 0 in the ladder and off that box.
// Wire key `seeded` stays; the row existing IS the seed.
//
// A NOTE ON THE WORD `STEP`. These are the LADDER's steps — what an operator
// is told ran. The pipeline's own stages (S1…S8 inside the three Enricher
// EFs) are a different sequence and deliberately do not line up: Reviews is
// step 5 but its Apify scrape FIRES at S2 and is collected after S4, because
// it depends only on the place id and overlaps the rest. Stages are a
// schedule; steps are a report. Nothing matches on the S-number.
//
// Step 8 was renamed `semantic` → `embedding` (§8.4); stored blobs and event
// payloads may still say `semantic` — readers fold, never rewrite. `pulse`
// (a subprocess of Details since MESITA-2027) and `menu` (operator input the
// Enricher never derived) were steps until then and are ignored on read,
// never folded.

export type StateBoolChip = "true" | "false" | "?" | "…";

/** Chip for a binary State fact. Loading and unknown stay distinct. */
export function stateBoolChip(
  value: boolean | "unknown" | "loading" | null | undefined,
): StateBoolChip {
  if (value === "loading") return "…";
  if (value === "unknown" || value == null) return "?";
  return value ? "true" : "false";
}

/** The profile states (web-admin's list, MESITA-6926), in the order the Profile States box prints them.
 *  Verified · Owned · Partnered · Rewards · Mesita Pay · Mesita Credits left
 *  with the MVP First Stage cut (MESITA-2106, MESITA-2115): nobody holds,
 *  proves, pays or redeems yet. Wire key `seeded` stays; the label is Created. */
export const GENERAL_STATE_FACTS = [
  { key: "building", label: "Building" },
  { key: "pulsing", label: "Pulsing" },
  { key: "enriching", label: "Rebuilding" },
  { key: "enriched", label: "Built" },
  { key: "disabled", label: "Disabled" },
] as const;

/** Premier tier chip (MESITA-2925, was Boost — MESITA-2809): Premier is a
 *  tier, not a yes/no — `places.boost_tier` 0 · 1 · 2 · 3 reads
 *  Off · Pro · Max (never a multiplier, MESITA-6389). */
export const BOOST_TIER_LABELS = ["Off", "Premier", "Max"] as const;

export function premierTierChip(tier: number | null | undefined): string {
  if (tier == null) return "?";
  return BOOST_TIER_LABELS[tier] ?? "?";
}

export type GeneralStateKey = (typeof GENERAL_STATE_FACTS)[number]["key"];

/** Facts where `true` is the problem: a Disabled place is switched off. The
 *  tables draw them rose when true and green when false. */
export const BAD_WHEN_TRUE: ReadonlySet<GeneralStateKey> = new Set(["building", "disabled"]);
