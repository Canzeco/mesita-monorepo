// The CREATE-door Description (§8.4 v3, gate D1) — step 7 of the ladder, run
// at the door. ONE batched prompt infers all Description fields from the thin
// Google-basics signals (name, address, zone/city, types, editorial summary),
// so the door costs one LLM call, not five. Runs on every create that has an
// OpenAI key, whoever the caller is. Create then starts the full build, whose
// step 7 redoes this with rich grounding; this quick profile is the fallback
// a failed build publishes (MESITA-6926, create-place.ts).
//
// Mesita tags are validated against the live catalog and stored (MESITA-2790).
// Mesita Families (1–5) come from the same call (MESITA-2891), unless the
// main Google category is not enabled on Mesita. Google categories are
// Google's own types (MESITA-2836): nothing here infers them.
// The place name is Google's (MESITA-6669): nothing here infers one.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { fetchPlaceTags, pickVocabularyTags } from "./tags.ts";
import {
  formatDescriptionParagraphs,
} from "../enrich/enrich-synthesis-profile.ts";
import { openaiChat } from "../enrich/enrich-config.ts";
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

type DoorProfile = {
  /** Null when the reply carried no tags array: Create then writes none. */
  tags: string[] | null;
  /** Mesita Families to store (MESITA-2891): see familiesToStore. */
  families: string[] | null | undefined;
  /** Mesita Zone (MESITA-2937); null when the reply gave none usable. */
  zone: string | null;
  description: string | null;
  reservationsLikely: boolean;
  semanticSummary: string | null;
};

type DoorSignals = {
  name: string;
  address?: string | null;
  // The Mesita Zone's hint:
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
  // Create's Categories limits (MESITA-4581): asked for in the prompt, kept below.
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
    '"semantic_summary":"<one dense English paragraph (~60-90 words) of what ' +
    'this place IS, for semantic search — no marketing voice>",' +
    '"families":["<slugs from the family list>"],' +
    '"zone":"<the Mesita Zone, or null>"}. ' +
    familiesRule("create", limits.families) + " " +
    ZONE_RULE + " " +
    RESERVATIONS_RULE + " " +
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
      semanticSummary: nonBlank(parsed.semantic_summary)?.slice(0, SUMMARY_MAX) ??
        null,
    };
  } catch {
    return null;
  }
}
