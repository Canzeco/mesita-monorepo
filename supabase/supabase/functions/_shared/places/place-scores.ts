// The Scores box on Mesita Business → Admin (MESITA-4515; on Profile until
// MESITA-4556).
//
// Home's organic lane (Places Organic while Home is one list, MESITA-6958;
// Popular Organic when it is split), the place screen's ranking. The numbers are the same
// functions Discovery uses. This read does not call Foursquare.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { premierFactorOf } from "../premier/boost.ts";
import { loadDiscoveryConfig } from "../discovery/discovery-config.ts";
import { recipeFor } from "../discovery/discovery-recipes.ts";
import { HOME_SPLIT } from "../discovery/discovery-feeds.ts";
import { FAMILIES } from "./place-taxonomy.ts";
import {
  foursquareBoost,
  googlePopularity,
  googleStarsFactor,
  premierBoost,
} from "../discovery/pipeline-signals-score.ts";
import { establishedBase, fetchGrowthTerms, growthWeight, type GrowthTerm } from "../discovery/review-growth.ts";
import { readPlaces } from "./place-read.ts";

/** The lane the card scores with: the one a rank with no mode reads (`recipeFor`). */
const SCORES_LANE = HOME_SPLIT ? "Popular Organic" : "Places Organic";

export type ScoreRow = {
  label: string;
  value: string;
  detail: string;
  href?: string | null;
};

export type PlaceScoreCard = {
  context: string;
  headline: string;
  rows: ScoreRow[];
};

const KNOWN = FAMILIES.map((family) => family.slug).filter((slug) => slug !== "undefined");

function num(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, "").replace(/\.0$/, "");
}

function times(value: number): string {
  const text = num(value);
  return text.endsWith(".00") ? `${text.slice(0, -3)}×` : `${text}×`;
}

export function explainPlaceScores(input: {
  rating: number | null;
  reviewCount: number | null;
  term: GrowthTerm | undefined;
  foursquarePopularity: number | null;
  foursquareUrl: string | null;
  tier: number;
  googleExp: number;
  /** The Google Stars exponent (MESITA-6911): stars^this inside Google; absent = 1. */
  starsExp?: number;
  foursquareExponent: number;
  premierExp: number;
  /** `params.mix.premierMultiplier` (MESITA-6694); absent = the default 2. */
  premierMultiplier?: number;
  history: string;
}): PlaceScoreCard {
  const established = establishedBase(input.rating, input.reviewCount);
  const w = input.term ? growthWeight(input.term.elapsedDays, null, input.term.kind) : 0;
  // MESITA-6911: stars act inside Google, stars^S × reviews.
  const starsIn = googleStarsFactor(input.rating, input.starsExp);
  const lifetime = established > 0 && starsIn > 0 ? Math.pow(established * starsIn, input.googleExp) : 0;
  const recentBase = input.term && (input.term.kind === "grow" || input.term.kind === "flat")
    ? Math.max(0, input.term.growthBase ?? 0)
    : null;
  // NEVER A DASH (Pato, 2026-11-21, MESITA-4556: "recent cannot be that
  // value. it must be zero, but never null"): with no measured growth yet
  // the recent term is 0, which is what ranking uses too (weight 0).
  const recent = recentBase !== null && recentBase > 0 && starsIn > 0 ? Math.pow(recentBase * starsIn, input.googleExp) : 0;
  const google = googlePopularity(
    { rating: input.rating, reviewCount: input.reviewCount },
    input.googleExp,
    input.term,
    undefined,
    input.starsExp,
  );
  const boost = foursquareBoost(input.foursquarePopularity, input.foursquareExponent);
  const factor = premierFactorOf(input.tier, input.premierMultiplier);
  const effective = premierBoost(factor, input.premierExp);
  const plan = input.tier === 2 ? "Max" : input.tier === 1 ? "Pro" : "No plan";
  const stars = typeof input.rating === "number" ? num(input.rating) : "—";
  const reviews = typeof input.reviewCount === "number" ? String(Math.round(input.reviewCount)) : "—";
  const raw = input.foursquarePopularity;
  return {
    context: `${SCORES_LANE} · the place screen's ranking`,
    headline: "Mesita popularity = Google popularity × Foursquare boost",
    rows: [
      {
        label: "Mesita popularity",
        value: num(google * boost),
        detail: "Premier and distance are not in this number.",
      },
      {
        label: "Google recent popularity",
        value: num(recent),
        detail: input.history,
      },
      {
        label: "Google lifetime popularity",
        value: num(lifetime),
        detail: `${reviews} reviews · ${stars} stars, stars to the power ${num(input.starsExp ?? 1)}`,
      },
      {
        label: "Google popularity",
        value: num(google),
        detail: `recent ${Math.round(w * 100)}% · lifetime ${Math.round((1 - w) * 100)}%`,
      },
      {
        label: "Foursquare popularity",
        value: raw === null ? "Unavailable" : num(raw),
        detail: raw === null ? "Unavailable · 1×" : `${times(boost)}`,
        href: input.foursquareUrl,
      },
      {
        label: "Premier boost",
        value: times(effective),
        detail: effective === 1 && factor !== 1
          ? `Your plan is ${plan}. ${SCORES_LANE} uses Premier exponent 0, so this lane applies 1×.`
          : `Your plan is ${plan}. This lane applies ${times(effective)}.`,
      },
      {
        label: "Distance",
        value: "—",
        detail: "Distance depends on the guest's location.",
      },
    ],
  };
}

function historySentence(
  rows: { observed_at: string; review_count: number }[] | null,
  term: GrowthTerm | undefined,
): string {
  if (!term || term.kind === "missing" || term.kind === "short") return "Collecting history.";
  if (term.kind === "fallback") return "Not enough nearby places to measure growth yet.";
  if (!rows || rows.length < 2) return "Collecting history.";
  const first = rows[0];
  const last = rows[rows.length - 1];
  const elapsed = (new Date(last.observed_at).getTime() - new Date(first.observed_at).getTime()) / 86_400_000;
  if (!(elapsed > 0)) return "Collecting history.";
  const delta = last.review_count - first.review_count;
  const perDay = delta / elapsed;
  const sign = delta > 0 ? "+" : "";
  return `${sign}${delta} reviews in ${Math.max(1, Math.round(elapsed))} days · ${num(perDay)}/day.`;
}

/** The card for one place. A failed growth read still returns the lifetime score. */
export async function loadPlaceScores(admin: SupabaseClient, placeId: string): Promise<PlaceScoreCard | null> {
  // Wave 1 (MESITA-5466): the profile row, the tier and the discovery config
  // need nothing from each other.
  const [profileRes, tierRow, cfg] = await Promise.all([
    readPlaces(admin, "google_stars_overall, google_review_count, google_place_id, foursquare_popularity, foursquare_url", { raw: true })
      .eq("id", placeId)
      .maybeSingle(),
    admin.from("places").select("premier_tier").eq("id", placeId).maybeSingle(),
    loadDiscoveryConfig(admin),
  ]);
  const { data, error } = profileRes;
  if (error || !data) return null;
  const recipe = recipeFor(undefined, "organic", cfg);
  // Wave 2: growth terms need the config, the observations the Google id.
  const googleId = (data as { google_place_id?: string | null }).google_place_id;
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const [terms, obs] = await Promise.all([
    fetchGrowthTerms(
      (args) => admin.rpc("discovery_growth_bases", args),
      cfg.general.requireActive === true,
      KNOWN,
    ),
    googleId
      ? admin
        .from("google_review_observations")
        .select("observed_at, review_count")
        .eq("place_id", placeId)
        .eq("google_place_id", googleId)
        .gte("observed_at", since)
        .order("observed_at", { ascending: true })
      : Promise.resolve(null),
  ]);
  const term = terms.get(placeId);
  let observations: { observed_at: string; review_count: number }[] | null = null;
  if (obs && !obs.error && Array.isArray(obs.data)) {
    observations = obs.data as { observed_at: string; review_count: number }[];
  }
  const row = data as {
    google_stars_overall: number | null;
    google_review_count: number | null;
    foursquare_popularity: number | null;
    foursquare_url: string | null;
  };
  return explainPlaceScores({
    rating: row.google_stars_overall,
    reviewCount: row.google_review_count,
    term,
    foursquarePopularity: row.foursquare_popularity,
    foursquareUrl: row.foursquare_url,
    tier: typeof tierRow.data?.premier_tier === "number" ? tierRow.data.premier_tier : 0,
    googleExp: recipe.googleExp,
    starsExp: recipe.starsExp,
    foursquareExponent: recipe.foursquareExponent,
    premierExp: recipe.premierExp,
    premierMultiplier: cfg.params.mix?.premierMultiplier,
    history: historySentence(observations, term),
  });
}
