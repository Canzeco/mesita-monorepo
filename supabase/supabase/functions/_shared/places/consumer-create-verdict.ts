// May this guest add this Google place to Mesita? (MESITA-4681, Pato
// 2026-11-22). One answer for the Generate preview and for the create, so the
// preview never offers Generate when the create would refuse:
//   - an anonymous visitor never adds a place ("ANONYMOUS USERS CANNOT ADD
//     PLACES TO MESITA"), except by paying on the guest web (MESITA-6612,
//     Pato 2026-12-10: add first, claim later): that start asks with
//     `payingVisitor` and gets the place's gates only;
//   - its main Google category must be allowed by Categories, unless Creation's
//     universal switch allows any; no minimum Google reviews or stars
//     (MESITA-6901, Pato 2026-12-14: the category is the only gate);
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
import { evaluatePlaceForMap } from "../discovery/map-engine.ts";
import { mainGoogleCategoryOnMesita } from "./categories.ts";
import { moneyLabel } from "../core/money-label.ts";
import { googleTypesPrimaryFirst } from "../integrations/google/google-table-b.ts";

type AddRefusal =
  | "sign_in"
  | "category_not_on_mesita";

/** Which line the verdict says: the refusal's code, or for an allowed add
 *  `paid` (its price) or `free`. */
type AddReason = AddRefusal | "paid" | "free";

type AddVerdict = {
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
  "enrichAllowAnyGoogleCategory"
> & Partial<Pick<EnrichmentConfig, "enrichConsumerCreatePaid">>;

/** Pure: the verdict from facts already read. Order: who, then the place. */
export function addVerdict(input: {
  signedIn: boolean;
  categoryAllowed: boolean;
  config: Gates;
  /** Payments' price to add a place, in US cents. */
  priceCents?: number;
}): AddVerdict {
  const { config } = input;
  const refuse = (code: AddRefusal, message: string): AddVerdict => ({
    canAdd: false,
    code,
    message,
    reason: code,
    values: {},
  });
  if (!input.signedIn) return refuse("sign_in", "Sign in to add places to Mesita.");
  if (!config.enrichAllowAnyGoogleCategory && !input.categoryAllowed) {
    return refuse("category_not_on_mesita", "This kind of place isn't on Mesita.");
  }
  // A paid add has no count limit (MESITA-5180, Pato: "there is not limit").
  if (config.enrichConsumerCreatePaid === true) {
    const price = moneyLabel(input.priceCents ?? 1000, "USD");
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
  const priceCents = prices.place_create_cents.default;
  if (!consumerId && opts.payingVisitor !== true) {
    return addVerdict({ signedIn: false, categoryAllowed: false, config, priceCents });
  }
  const anyType = config.enrichAllowAnyGoogleCategory;
  const main = anyType
    ? { enabled: true }
    : await mainGoogleCategoryOnMesita(admin, googleTypesPrimaryFirst(preview.primaryType, preview.types));
  const type = evaluatePlaceForMap(preview.primaryType, { anyType });
  return addVerdict({
    signedIn: true,
    categoryAllowed: main.enabled && type.eligible,
    config,
    priceCents,
  });
}
