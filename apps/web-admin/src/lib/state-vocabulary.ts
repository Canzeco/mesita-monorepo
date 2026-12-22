// State — two boxes (Pato, 2026-08-25 · Profile States + Enrichment Steps, 2026-10-13).
//
//   STATE FACTS (6)  The yes/no facts the tables read off a search row
//                 (GENERAL_STATE_FACTS). Their words are Mesita Business's,
//                 read from @mesita/place-profile's place-boxes.ts, never
//                 retyped (MESITA-7698): New · Trading · Build running ·
//                 Full · Hidden · Deleted. They read Building · Pulsing ·
//                 Rebuilding · Built · Disabled until then. The keys are
//                 wire and filter keys and keep their names.
//   PROFILE STATS (2)  their own box (MESITA-2735): Viewed · Liked — unique
//                 members from place_activity. No request count.
//                 All are bools (`true` / `false`). Hidden is the
//                 operator's off switch (places.status is not active):
//                 `true` is the warning.
//   ENRICHMENT STEPS (8)  their own box: 1. Details Enriched …
//                 8. Vectors Enriched, each a bool (called or not).
//                 Seed is Create-only and is not a step on this box.
//                 The stored key of function 8 stays `embedding`.
//
// Repeating the row name on the chip is redundant. Build running is the live
// run; Full is last-completed — they are independent. There is ONE ladder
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

import { BUILD_RUNNING, googleStatus, PLACE_WORD, PROFILE_WORD } from "@mesita/place-profile/lib/place-boxes";

/** The yes/no facts of a place (docs/places/place-states.md), each under the
 *  word Mesita Business gives that value (place-boxes.ts, MESITA-7698).
 *
 *  MESITA-6926: Create runs the whole pipeline and a new place is hidden
 *  (places.status = "building") until its first build lands: New is that
 *  hidden first build. Build running is a live Rebuild run on a place
 *  already built (wire key `enriching`); Full is the last full build that
 *  landed (wire key `enriched`, `enriched_at` set). Trading is Google saying
 *  the business operates (key `pulsing`). */
export const GENERAL_STATE_FACTS = [
  { key: "building", label: PLACE_WORD.new },
  { key: "pulsing", label: googleStatus("OPERATIONAL") },
  { key: "enriching", label: BUILD_RUNNING },
  { key: "enriched", label: PROFILE_WORD.full },
  { key: "disabled", label: PLACE_WORD.hidden },
  { key: "deleted", label: PLACE_WORD.deleted },
] as const;

type GeneralStateKey = (typeof GENERAL_STATE_FACTS)[number]["key"];

/** Facts where `true` is the problem: a Hidden place is switched off, a
 *  New place is still hidden from guests. The tables draw them rose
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
