// May this guest add this Google place to Mesita? (MESITA-4681, Pato
// 2026-11-22). One answer for the Generate preview and for the create, so the
// preview never offers Generate when the create would refuse:
//   - an anonymous visitor never adds a place ("ANONYMOUS USERS CANNOT ADD
//     PLACES TO MESITA"), except by paying on the guest web (MESITA-6612,
//     Pato 2026-12-10: add first, claim later): that start asks with
//     `payingVisitor` and gets the place's gates only;
//   - the place needs Creation's minimum Google reviews (consumer app only);
//   - its main Google category must be allowed by Atlas, unless Creation's
//     universal switch allows any;
//   - no count: a guest adds any number of places, a day or a month
//     (MESITA-6309, MESITA-6315, Pato 2026-12-07).
// The preview still shows a place that fails; only Generate is off.
//
// A CODE, NOT ONLY WORDS (MESITA-5899): beside the English `message` the
// verdict carries `reason` (which sentence) and `values` (its numbers), so
// the guest's app writes the line in the guest's language; `message` stays
// for any reader that knows no `reason`.

import { readPlatformPrices } from "../pricing/platform-prices.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { EnrichmentConfig } from "../enrich/enrichment-config.ts";
import type { PlacePreview } from "../integrations/google/google-places.ts";
import { loadDiscoveryConfig } from "../discovery/discovery-config.ts";
import { evaluatePlaceForMap, floorOf } from "../discovery/map-engine.ts";
import { mainGoogleCategoryOnMesita } from "./categories.ts";
import { moneyLabel } from "../core/money-label.ts";
import { googleTypesPrimaryFirst } from "../integrations/google/google-table-b.ts";

export type AddRefusal =
  | "sign_in"
  | "below_min_reviews"
  | "category_not_on_mesita"
  /** Discovery's place rules (rating and popularity floors), as Create applies them. */
  | "place_rules";

/** Which line the verdict says: the refusal's code, a Discovery floor's own
 *  code under `place_rules` (below_min_rating, below_min_reviews,
 *  below_min_popularity), or for an allowed add `paid` (its price) or
 *  `free`. */
export type AddReason = AddRefusal | "paid" | "free" | string;

/** A Discovery floor that refused the place: its code, its English words and
 *  the floor it missed. */
export type PlaceRulesRefusal = { code: string; reason: string; min?: number };

export type AddVerdict = {
  canAdd: boolean;
  code: AddRefusal | null;
  /** One line the dialog shows under the title (English). */
  message: string;
  /** The line's code and its numbers, for the guest's language (MESITA-5899). */
  reason: AddReason;
  values: Record<string, string | number>;
};

type Gates = Pick<
  EnrichmentConfig,
  "enrichConsumerMinGoogleReviews" | "enrichAllowAnyGoogleCategory"
> & Partial<Pick<EnrichmentConfig, "enrichConsumerCreatePaid" | "enrichConsumerCreatePriceCents">>;

/** Pure: the verdict from facts already read. Order: who, then the place. */
export function addVerdict(input: {
  signedIn: boolean;
  reviewCount: number | null;
  categoryAllowed: boolean;
  /** Discovery's floors refused the place (Create's Map gate). */
  placeRulesRefusal?: PlaceRulesRefusal | null;
  config: Gates;
}): AddVerdict {
  const { config } = input;
  const refuse = (
    code: AddRefusal,
    message: string,
    values: Record<string, string | number> = {},
    reason: AddReason = code,
  ): AddVerdict => ({
    canAdd: false,
    code,
    message,
    reason,
    values,
  });
  if (!input.signedIn) return refuse("sign_in", "Sign in to add places to Mesita.");
  const min = config.enrichConsumerMinGoogleReviews;
  if (min > 0 && (input.reviewCount ?? 0) < min) {
    return refuse(
      "below_min_reviews",
      `Mesita adds places with at least ${min} Google reviews.`,
      { min },
    );
  }
  if (!config.enrichAllowAnyGoogleCategory && !input.categoryAllowed) {
    return refuse("category_not_on_mesita", "This kind of place isn't on Mesita.");
  }
  const rules = input.placeRulesRefusal;
  if (rules) {
    return refuse("place_rules", rules.reason, rules.min !== undefined ? { min: rules.min } : {}, rules.code);
  }
  // A paid add has no count limit (MESITA-5180, Pato: "there is not limit").
  if (config.enrichConsumerCreatePaid === true) {
    const price = moneyLabel(config.enrichConsumerCreatePriceCents ?? 1000, "USD");
    return {
      canAdd: true,
      code: null,
      message: `Adding a place to Mesita costs ${price}.`,
      reason: "paid",
      values: { price },
    };
  }
  return {
    canAdd: true,
    code: null,
    message: "Adding this place to Mesita is free.",
    reason: "free",
    values: {},
  };
}

/**
 * The Generate preview's verdict: every gate Create will apply to this guest
 * and this place, from the Details the preview already read. `consumerId`
 * null is an anonymous visitor, refused `sign_in` unless `payingVisitor`
 * (the guest web's paid add, MESITA-6612): then only the place is judged.
 */
export async function previewAddVerdict(
  admin: SupabaseClient,
  consumerId: string | null,
  preview: PlacePreview,
  config: EnrichmentConfig,
  opts: { payingVisitor?: boolean } = {},
): Promise<AddVerdict> {
  // MESITA-6354/6388: the price is Admin › Pricing's, one in every country.
  const { prices } = await readPlatformPrices(admin);
  config = { ...config, enrichConsumerCreatePriceCents: prices.place_create_cents.default };
  if (!consumerId && opts.payingVisitor !== true) {
    return addVerdict({ signedIn: false, reviewCount: null, categoryAllowed: false, config });
  }
  const anyType = config.enrichAllowAnyGoogleCategory;
  const [map, main] = await Promise.all([
    loadDiscoveryConfig(admin).then((c) => c.map),
    anyType
      ? Promise.resolve({ enabled: true })
      : mainGoogleCategoryOnMesita(admin, googleTypesPrimaryFirst(preview.primaryType, preview.types)),
  ]);
  const rules = evaluatePlaceForMap(map, {
    primaryType: preview.primaryType,
    rating: preview.rating,
    reviewCount: preview.reviewCount,
  }, { anyType });
  // The type rule reads as the category refusal; the floors keep their words.
  const typeRefused = !rules.eligible && rules.code === "family_not_eligible";
  return addVerdict({
    signedIn: true,
    reviewCount: preview.reviewCount,
    categoryAllowed: main.enabled && !typeRefused,
    placeRulesRefusal: rules.eligible || typeRefused
      ? null
      : { code: rules.code, reason: rules.reason, ...floorOf(map, rules.code) },
    config,
  });
}
