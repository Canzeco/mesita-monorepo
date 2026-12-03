// The CREATE-door Description (§8.4 v3, gate D1) — function 4 of the Create
// run. ONE batched prompt infers all Description fields from the thin
// Google-basics signals (name, address, zone/city, types, editorial summary),
// so the door costs one LLM call, not five. Runs ONLY when the create does not
// queue a full Enrich (business creates queue; the Enricher's step 7
// redoes this properly minutes later with rich grounding).
//
// Mesita tags are validated against the live catalog and stored (MESITA-2790).
// Mesita Families (1–5) come from the same call (MESITA-2891), unless the
// main Google category is not enabled on Mesita. Google categories are
// Google's own types (MESITA-2836): nothing here infers them.
// Mesita Name is returned as a CANDIDATE — only the mesita-name-door may
// land it (gate D2).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { fetchPlaceTags, pickVocabularyTags } from "./tags.ts";
import {
  formatDescriptionParagraphs,
} from "../enrich/enrich-synthesis-profile.ts";
import { openaiChat } from "../enrich/enrich-config.ts";
import { ENRICH_FIELD_LIMITS } from "../enrich/enrich-field-limits.ts";
import { loadEnrichmentConfig, stageFieldLimits } from "../enrich/enrichment-config.ts";
import { capPresentation } from "../discovery/presentation-cap.ts";
import { loadModelsConfig } from "../core/models-config.ts";
import {
  RESERVATIONS_RULE,
  reservationsLikelyFromInference,
} from "../reservations/infer-place-reservations.ts";
import { fetchPlaceFamilies } from "./categories.ts";
import {
  familiesRule,
  familyHintLine,
  familiesToStore,
  familyVocabularyLines,
  isGoogleCategoryEnabled,
  mainGoogleCategory,
  settleRestaurants,
  pickFamilies,
} from "./families-infer.ts";
import { pickZone, ZONE_RULE } from "./zone-infer.ts";
import { nonBlank } from "../core/input.ts";

export type DoorProfile = {
  /** Null when the reply carried no tags array: Create then writes none. */
  tags: string[] | null;
  /** Mesita Families to store (MESITA-2891): see familiesToStore. */
  families: string[] | null | undefined;
  /** Mesita Zone (MESITA-2937); null when the reply gave none usable. */
  zone: string | null;
  description: string | null;
  reservationsLikely: boolean;
  mesitaNameCandidate: string | null;
  semanticSummary: string | null;
};

export type DoorSignals = {
  name: string;
  address?: string | null;
  // The branch anchor for the FRANCHISE RULE and the Mesita Zone's hint:
  // zone is Google's colonia / neighborhood, city the fallback. Both ride in
  // from the Google spine `fetchGoogleBasics` just resolved.
  zone?: string | null;
  city?: string | null;
  googleTypes?: string[] | null;
  editorialSummary?: string | null;
  priceLevel?: number | null;
};

const SUMMARY_MAX = 700;

export async function synthesizeDoorProfile(
  admin: SupabaseClient,
  openaiKey: string,
  signals: DoorSignals,
): Promise<DoorProfile | null> {
  const [tagVocab, models, limitsCfg, familyVocab, enabled] = await Promise.all([
    fetchPlaceTags(admin),
    loadModelsConfig(admin),
    loadEnrichmentConfig(admin),
    fetchPlaceFamilies(admin),
    isGoogleCategoryEnabled(admin, mainGoogleCategory(signals.googleTypes, null)),
  ]);
  const familyLines = enabled ? familyVocabularyLines(familyVocab) : [];
  const familyHint = familyHintLine(signals.googleTypes, null);
  const tagSlugs = new Set(tagVocab.map((t) => t.slug));
  // Create's Atlas limits (MESITA-4581): asked for in the prompt, kept below.
  const limits = stageFieldLimits(limitsCfg, "create");

  const placeLines = [
    `Name: ${signals.name}`,
    signals.address ? `Address: ${signals.address}` : "",
    signals.zone ? `Neighborhood / zone: ${signals.zone}` : "",
    signals.city ? `City: ${signals.city}` : "",
    signals.googleTypes?.length
      ? `Google types: ${signals.googleTypes.join(", ")}`
      : "",
    signals.editorialSummary ? `Summary: ${signals.editorialSummary}` : "",
    typeof signals.priceLevel === "number"
      ? `Price level: ${signals.priceLevel}`
      : "",
  ].filter(Boolean).join("\n");

  const systemContent =
    "You are Mesita's create-door profiler. From the thin Google signals " +
    "provided, return ONE JSON object with EXACTLY these keys: " +
    '{"tags":["<0-' + String(limits.tags) + ' slugs from the tag list>"],' +
    '"presentation":"<2-3 short English paragraphs separated by \\n\\n, at most ' +
    String(limits.presentation) + ' characters in all>",' +
    '"reservations_likely":<boolean>,' +
    '"mesita_name":"<clean display name, proper case; null when the given ' +
    'name already follows the MESITA NAME rule below>",' +
    '"semantic_summary":"<one dense English paragraph (~60-90 words) of what ' +
    'this place IS, for semantic search — no marketing voice>",' +
    '"families":["<slugs from the family list>"],' +
    '"zone":"<the Mesita Zone, or null>"}. ' +
    familiesRule("create", limits.families) + " " +
    ZONE_RULE + " " +
    RESERVATIONS_RULE + " " +
    "MESITA NAME: strip slogans, legal forms (S.A. de C.V., LLC, Inc.), " +
    "store numbers and internal branch codes. FRANCHISE RULE — a chain " +
    "branch is named BRAND + WHERE IT IS. When the place is one location of " +
    "a franchise or chain (a brand with many branches: Starbucks, Tim " +
    "Hortons, Domino's, Carl's Jr.), the bare brand is NOT a usable name, " +
    "because every branch in the city would read identically. Keep the " +
    'locating qualifier the given name already carries, or append the ' +
    'neighborhood/zone from the Place block when it carries none ' +
    '("Starbucks" in Polanco -> "Starbucks Polanco"); use the city only ' +
    "when no zone is given, and never invent a branch or a location the " +
    "Place block does not show. An INDEPENDENT place — one location, not a " +
    "chain — is NOT a franchise: never bolt a zone onto it. " +
    "Slugs are copied VERBATIM from the lists. English only. No invented " +
    "facts, ratings, or prices — thin sources mean shorter honest text.";
  const userPrompt =
    `Tags:\n${tagVocab.map((t) => t.slug).join(", ")}\n\n` +
    (familyLines.length ? `Families (FAMILY LIST):\n${familyLines.join("\n")}\n\n` : "") +
    (familyLines.length && familyHint ? `${familyHint}\n\n` : "") +
    `Place:\n${placeLines}`;

  try {
    const res = await openaiChat({
      key: openaiKey,
      model: models.enricherModel || "gpt-6-luna",
      temperature: 0.2,
      json: true,
      messages: [
        { role: "system", content: systemContent },
        { role: "user", content: userPrompt },
      ],
    });
    if (!res.ok || !res.parsed) return null;
    const parsed = res.parsed as Record<string, unknown>;

    const tags = pickVocabularyTags(parsed.tags, tagSlugs, limits.tags);
    const description = (() => {
      const d = nonBlank(parsed.presentation);
      return d
        ? capPresentation(formatDescriptionParagraphs(d), limits.presentation)
        : null;
    })();
    const nameMax = ENRICH_FIELD_LIMITS.placeName?.max ?? 80;
    return {
      tags,
      families: familiesToStore(
        settleRestaurants(
          pickFamilies(parsed.families, familyVocab, limits.families),
          mainGoogleCategory(signals.googleTypes, null),
          parsed.families,
        ),
        enabled,
      ),
      zone: pickZone(parsed.zone, signals.city),
      description,
      reservationsLikely: reservationsLikelyFromInference(parsed),
      mesitaNameCandidate: nonBlank(parsed.mesita_name)?.slice(0, nameMax) ?? null,
      semanticSummary: nonBlank(parsed.semantic_summary)?.slice(0, SUMMARY_MAX) ??
        null,
    };
  } catch {
    return null;
  }
}
