// May this guest add this Google place to Mesita? (MESITA-4681, Pato
// 2026-11-22). One answer for the Generate preview and for the create, so the
// preview never offers Generate when the create would refuse:
//   - an anonymous visitor never adds a place ("ANONYMOUS USERS CANNOT ADD
//     PLACES TO MESITA");
//   - the place needs Creation's minimum Google reviews (consumer app only);
//   - its main Google category must be allowed by Atlas, unless Creation's
//     universal switch allows any;
//   - a guest adds at most Creation's places per calendar month (Mexico City),
//     counted over the guest's own free adds (consumer-place-create: Business
//     adds and paid adds are not the guest's allowance, MESITA-6182) as the
//     larger of two counts: the month slots the add reserved before it spent
//     (create-quota.ts, place_creation_attempts) and the `created` opens in
//     place_open_events. A ledger write that fails cannot let an add through.
// The preview still shows a place that fails; only Generate is off.
//
// A CODE, NOT ONLY WORDS (MESITA-5899): beside the English `message` the
// verdict carries `reason` (which sentence) and `values` (its numbers), so
// the guest's app writes the line in the guest's language; `message` stays
// for any reader that knows no `reason`.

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
  | "monthly_limit"
  /** Discovery's place rules (rating and popularity floors), as Create applies them. */
  | "place_rules";

/** Which line the verdict says: the refusal's code, a Discovery floor's own
 *  code under `place_rules` (below_min_rating, below_min_reviews,
 *  below_min_popularity), or for an allowed add `paid` (its price) or
 *  `month_left` (the month's count). */
export type AddReason = AddRefusal | "paid" | "month_left" | string;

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
  /** The guest's month: null for an anonymous visitor. */
  monthly: { limit: number; used: number } | null;
};

type Gates = Pick<
  EnrichmentConfig,
  "enrichConsumerMinGoogleReviews" | "enrichConsumerCreatesPerMonth" | "enrichAllowAnyGoogleCategory"
> & Partial<Pick<EnrichmentConfig, "enrichConsumerCreatePaid" | "enrichConsumerCreatePriceCents">>;

/** Pure: the verdict from facts already read. Order: who, then the place, then the month. */
export function addVerdict(input: {
  signedIn: boolean;
  reviewCount: number | null;
  categoryAllowed: boolean;
  /** Discovery's floors refused the place (Create's Map gate). */
  placeRulesRefusal?: PlaceRulesRefusal | null;
  usedThisMonth: number;
  config: Gates;
}): AddVerdict {
  const { config } = input;
  const limit = config.enrichConsumerCreatesPerMonth;
  const monthly = input.signedIn ? { limit, used: input.usedThisMonth } : null;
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
    monthly,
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
      monthly: null,
    };
  }
  if (input.usedThisMonth >= limit) {
    return refuse(
      "monthly_limit",
      `You've added your ${limit} places this month. More next month.`,
      { limit },
    );
  }
  const left = limit - input.usedThisMonth;
  return {
    canAdd: true,
    code: null,
    message: `You can add ${limit} places a month to Mesita · ${left} left.`,
    reason: "month_left",
    values: { limit, left },
    monthly,
  };
}

/** The first instant of this calendar month in Mexico City (UTC-6, no DST since 2022). */
export function monthStartMexicoCity(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() - 6 * 60 * 60 * 1000);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1, 6)).toISOString();
}

/** The caller of the guest's free add: place_open_events.caller. */
export const GUEST_ADD_CALLER = "consumer-place-create";
/** The caller of the month slot's place_creation_attempts row (apart from the
 *  preview meter's own rows, which count previews). */
export const MONTH_SLOT_CALLER = "consumer-place-create-month";

/** Places this guest added this month with the free add (never a Business
 *  add or a paid one). The larger of the reserved month slots and the
 *  created lines, so a missed ledger line still counts. A failed read counts
 *  as the limit: fail closed. */
export async function placesAddedThisMonth(
  admin: SupabaseClient,
  consumerId: string,
  limit: number,
): Promise<number> {
  const since = monthStartMexicoCity();
  const [ledger, slots] = await Promise.all([
    admin
      .from("place_open_events")
      .select("id", { count: "exact", head: true })
      .eq("consumer_id", consumerId)
      .eq("caller", GUEST_ADD_CALLER)
      .eq("outcome", "created")
      .gte("created_at", since),
    admin
      .from("place_creation_attempts")
      .select("id", { count: "exact", head: true })
      .eq("consumer_id", consumerId)
      .eq("caller", MONTH_SLOT_CALLER)
      .gte("created_at", since),
  ]);
  if (ledger.error || ledger.count === null || slots.error || slots.count === null) return limit;
  return Math.max(ledger.count, slots.count);
}

/**
 * The Generate preview's verdict: every gate Create will apply to this guest
 * and this place, from the Details the preview already read. `consumerId`
 * null is an anonymous visitor.
 */
export async function previewAddVerdict(
  admin: SupabaseClient,
  consumerId: string | null,
  preview: PlacePreview,
  config: EnrichmentConfig,
): Promise<AddVerdict> {
  if (!consumerId) {
    return addVerdict({ signedIn: false, reviewCount: null, categoryAllowed: false, usedThisMonth: 0, config });
  }
  const anyType = config.enrichAllowAnyGoogleCategory;
  const [map, main, used] = await Promise.all([
    loadDiscoveryConfig(admin).then((c) => c.map),
    anyType
      ? Promise.resolve({ enabled: true })
      : mainGoogleCategoryOnMesita(admin, googleTypesPrimaryFirst(preview.primaryType, preview.types)),
    placesAddedThisMonth(admin, consumerId, config.enrichConsumerCreatesPerMonth),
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
    usedThisMonth: used,
    config,
  });
}
