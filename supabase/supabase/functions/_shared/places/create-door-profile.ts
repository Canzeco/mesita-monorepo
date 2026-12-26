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
  decideReservations,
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
import { reportCrenupSteps, stepDone, stepFailed } from "../enrich/crenup-report.ts";
import { writePlace } from "./place-doc.ts";
import { runPlaceEmbeddingsOnUpdate } from "./place-embeddings.ts";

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

async function synthesizeDoorProfile(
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

/** The door step of createMinimalPlace: infer the quick profile, write it,
 *  stamp step 7, seed Reserve, then embed (step 8). Never throws. */
export async function writeDoorProfile(admin: SupabaseClient, opts: {
  placeId: string;
  name: string;
  /** The place columns Create just saved. */
  place: Record<string, unknown>;
  googleTypes: string[];
  editorialSummary: string | null;
  reservationEvidence: { googleReservable?: boolean | null; bookingUrl: string | null };
  /** The product caller's EF name: the log prefix. */
  callerName: string;
}): Promise<void> {
  const { placeId, name, place, googleTypes, editorialSummary, reservationEvidence, callerName } = opts;
  // ── 7 DESCRIPTION + 8 EMBEDDING at the door (§8.4 v4, gate D1) ─────────
  // Best-effort — nothing here ever fails the create.
  // The Reserve seed (MESITA-3623). Without the door's model read it still
  // lands from Google and the booking link, so the column's default (on)
  // never stands in for an answer.
  let reservationsSeeded = false;
  try {
    const openaiKey = Deno.env.get("OPENAI_KEY")?.trim();
    if (openaiKey) {
      const door = await synthesizeDoorProfile(admin, openaiKey, {
        name,
        address: (place.address ?? null) as string | null,
        zone: (place.zone ?? null) as string | null,
        city: (place.city ?? null) as string | null,
        googleTypes,
        // Google's blurb rides the envelope, not `basics` — it is a
        // classifier input, not a place column (MESITA-2144).
        editorialSummary,
        priceLevel: typeof place.price_level === "number"
          ? place.price_level
          : null,
      });
      if (door) {
        const patch: Record<string, unknown> = {};
        // Mesita tags (MESITA-2790): the door's slugs, already validated
        // against place_tags, land in `tags`; every Enrich replaces them.
        // The Google categories are the trigger's (MESITA-2836).
        if (door.description) patch.description = door.description;
        if (door.tags) patch.tags = door.tags;
        // Mesita Families (MESITA-2891): the door's 1–5, or none for a
        // not-enabled main Google category; a useless reply writes nothing.
        if (door.families !== undefined) patch.family_keys = door.families;
        // Mesita Zone (MESITA-2937): the door's inference replaces the
        // Google neighborhood the spine seeded; none keeps the seed.
        if (door.zone) patch.zone = door.zone;
        // The seed for a place nobody has answered for yet; an operator's
        // channel pick supersedes it from then on (MESITA-1737). Google's
        // answer, then a booking link, then the model; a miss is off
        // (MESITA-3623).
        patch.reservations_enabled = decideReservations({
          ...reservationEvidence,
          modelSaysLikely: door.reservationsLikely,
        });
        if (door.semanticSummary) {
          patch.embedding_source_text = door.semanticSummary;
        }
        const doorWrite = await writePlace(admin, {
          mode: "update",
          id: placeId,
          patch,
        });
        reservationsSeeded = doorWrite.ok;
        await reportCrenupSteps(admin, placeId, {
          description: doorWrite.ok
            ? stepDone(
              `Door Description — ${door.tags?.length ?? 0} Mesita tag(s), ` +
                `Semantic Summary inferred.`,
              { via: "create" },
            )
            : stepFailed(
              `Door Description persist failed — ${
                doorWrite.ok ? "" : doorWrite.error
              }`,
            ),
        });
      }
    }
    if (!reservationsSeeded) {
      await writePlace(admin, {
        mode: "update",
        id: placeId,
        patch: { reservations_enabled: decideReservations(reservationEvidence) },
      });
    }
    // 8 EMBEDDING — embed-only summary vector of what the door just wrote; the
    // embedding stamp lands where the vector write is observed
    // (place-embeddings).
    await runPlaceEmbeddingsOnUpdate(
      admin,
      placeId,
      Deno.env.get("OPENAI_KEY")?.trim(),
      `${callerName}/on-create`,
      "create",
      "stored",
    );
  } catch (err) {
    console.error(`[${callerName}/on-create] door:`, err);
  }
}
