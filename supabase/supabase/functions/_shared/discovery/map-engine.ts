// THE PLACE RULE: what Google Search, Create and the Name search bars may
// admit. One question, the place's type: its main Google type must give it a
// guest family. There is no minimum of any kind (MESITA-7415, Pato: "no
// importa si el lugar solo tiene 0 estrellas en Google"): a place with no
// stars or no reviews is found, shown and added like any other. Closed places
// and places Mesita already holds are refused elsewhere (create-place.ts).

import { type EligibilityResult, familiesForGoogleType } from "./sourcing.ts";

/**
 * THE category gate (MESITA-2974): a Google type is on Mesita when the type
 * map gives it a guest family. Undefined is not one, so salons, gyms, shops
 * and hotels fail here. It used to run three paths — the Nearby batteries,
 * the retired category twin and this map — and the twin's
 * ["undefined"] let a guest's open mint "Hello Salon" (MESITA-2962). Categories'
 * switch (`catalog_membership.enabled`, read by Create) must say the same;
 * the weekly pipeline audit flags them apart (PA-MEMBERSHIP-DRIFT:gate).
 */
export function primaryTypeClearsMapTypes(
  primaryType: string | null | undefined,
): boolean {
  return familiesForGoogleType(primaryType).length > 0;
}

/** The type gate as a verdict: Text Search, Place Details and Create. */
export function evaluatePlaceForMap(
  primaryType: string | null | undefined,
  /** Creation's universal switch (MESITA-4681): any type passes. */
  opts: { anyType?: boolean } = {},
): EligibilityResult {
  if (opts.anyType || primaryTypeClearsMapTypes(primaryType)) return { eligible: true };
  return {
    eligible: false,
    code: "family_not_eligible",
    reason: "This kind of place isn't one of Mesita's place types (Discovery's place rules).",
  };
}
