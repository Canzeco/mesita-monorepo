// The Render commit and stop, for internal-enricher-place-write: the finished
// profile written around pins and operator fields, or a failed run's stop
// (MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { writePlace } from "../places/place-doc.ts";
import { validateProfilePatch } from "../places/place-patch-validate.ts";
import { mirrorPlacePhotos, saveGalleryAnalyses } from "../places/store-place-images.ts";
import { pairedAnalyses } from "./photo-analysis.ts";
import { activeFieldPins, readFieldPins, stripPinnedColumns } from "./enrich-corrections.ts";
import { readOperatorFields, stripOperatorFields } from "../places/operator-fields.ts";
import { reportCrenupSteps, stepFailed } from "./crenup-report.ts";
import { enrichmentCommit, enrichmentConflicts } from "./commit.ts";
import { fillPlaceProfile } from "./synthesize-profile.ts";
import { withoutFoundFlags } from "../places/profile-patch-found.ts";
import { galleryFromPatch, patchWithoutGallery } from "./photos.ts";
import { closedListingPatch, contentStateAfterStop, enrichmentStop } from "./stop.ts";
import { publishBuiltPlace } from "./publish.ts";
import { enrichStepOutcomes } from "./steps.ts";
import { readRunCost, recordRunCost, succeededRunRecorded } from "./run-cost.ts";
import { readPlaces } from "../places/place-read.ts";
import { pickCardColor } from "../places/card-color-pick.ts";
import { embedStoredPresentation } from "../places/place-embeddings.ts";

export async function writeEnrichment(
  ctx: { env: { url: string }; admin: SupabaseClient },
  body: unknown,
): Promise<Response> {
  const { env, admin } = ctx;
  const runCost = readRunCost(body);
  const stop = enrichmentStop(body);
  if (stop.kind === "invalid") return json({ ok: false, error: stop.error }, 400);
  if (stop.kind === "stop") {
    // A failed run still paid; a closed listing stopped before the paid steps.
    // A run whose commit landed (the response was lost) is already recorded.
    if (!await succeededRunRecorded(admin, stop.placeId, runCost)) {
      await recordRunCost(
        admin,
        stop.placeId,
        runCost,
        stop.closed ? "abandoned" : "failed",
        stop.closed ? "Google reports the place permanently closed" : "The Render task failed",
      );
    }
    if (stop.closed) {
      // Recorded first, so the fact stays queryable whatever the clear does.
      const recorded = await writePlace(admin, {
        mode: "update",
        id: stop.placeId,
        patch: closedListingPatch(new Date().toISOString()),
      });
      if (!recorded.ok) return json({ ok: false, error: recorded.error }, 500);
      await reportCrenupSteps(admin, stop.placeId, {
        details: stepFailed(
          "Google reports this place permanently closed; the run stopped before any paid step.",
          { via: "render" },
        ),
      });
    }
    const { data, error } = await readPlaces(admin, "content_state, enriched_at")
      .eq("id", stop.placeId)
      .maybeSingle();
    if (error) return json({ ok: false, error: error.message }, 500);
    const next = contentStateAfterStop({
      content_state: (data?.content_state ?? null) as string | null,
      enriched_at: (data?.enriched_at ?? null) as string | null,
    });
    // A first build that failed still publishes the place: Create wrote its
    // door profile before the build started (MESITA-6926).
    await publishBuiltPlace(admin, stop.placeId);
    if (!next) {
      return json({ ok: true, placeId: stop.placeId, content_state: data?.content_state ?? null });
    }
    // The read above picks ready (contentStateAfterStop). The write itself matches only a
    // row that is still generating, so a finish that landed in between is
    // not overwritten.
    const cleared = await writePlace(admin, {
      mode: "update",
      id: stop.placeId,
      patch: { content_state: next },
      onlyWhile: "generating",
      select: "content_state",
      selectMode: "maybeSingle",
    });
    if (!cleared.ok) return json({ ok: false, error: cleared.error }, 500);
    if (!cleared.row) {
      return json({ ok: true, placeId: stop.placeId, content_state: null });
    }
    return json({ ok: true, placeId: stop.placeId, content_state: next });
  }

  const commit = enrichmentCommit(body);
  if (!commit.ok) return json({ ok: false, error: commit.error }, 400);
  const { data: versionRow, error: versionErr } = await readPlaces(admin, "updated_at, content_state, enriched_at, enrichment_sources, google_source_types, google_types, google_tags, category",)
    .eq("id", commit.placeId)
    .maybeSingle();
  if (versionErr) return json({ ok: false, error: versionErr.message }, 500);
  // An early look, so a run that already lost skips the synthesis and the
  // mirror. The write below checks again in the same SQL call (MESITA-6260).
  if (commit.baseUpdatedAt && enrichmentConflicts((versionRow?.updated_at ?? null) as string | null, commit.baseUpdatedAt)) {
    return await keepPreviousProfile(admin, commit.placeId);
  }
  const validated = validateProfilePatch(commit.patch);
  if (!validated.ok) return json({ ok: false, error: validated.error }, 400);

  const filled = await fillPlaceProfile(admin, commit.placeId, validated.patch, {
    serpSummary: commit.serpSummary,
  }, {
    google_source_types: versionRow?.google_source_types,
    google_types: versionRow?.google_types,
    google_tags: versionRow?.google_tags,
    category: versionRow?.category,
  });
  // A pin is a person's correction (docs/enrichment/triggers-and-pins.md): the
  // run writes around it, never over it.
  const pins = activeFieldPins(readFieldPins(versionRow?.enrichment_sources));
  const unpinned = stripPinnedColumns(filled.patch, pins);
  if (unpinned.skipped.length > 0) {
    console.log(`[enrich] ${commit.placeId}: kept pinned ${unpinned.skipped.join(", ")}`);
  }
  // An operator's name, Presentation or tags stick through every Enrich
  // (MESITA-2829): the run writes around them until the operator's Reset.
  const owned = readOperatorFields(versionRow?.enrichment_sources);
  const unowned = stripOperatorFields(unpinned.update, owned);
  if (unowned.skipped.length > 0) {
    console.log(`[enrich] ${commit.placeId}: kept operator ${unowned.skipped.join(", ")}`);
  }
  // An owned gallery (MESITA-3513) drops every gallery key, legacy names too,
  // so neither the photos nor their analyses are written over it.
  let patch = owned.includes("photos") ? patchWithoutGallery(unowned.update) : unowned.update;
  const gallery = galleryFromPatch(patch);
  let stored: { sourceUrl: string; publicUrl: string }[] = [];
  if (gallery.length === 0) {
    patch = patchWithoutGallery(patch);
  } else if (!commit.mirrorPhotos) {
    // Instagram and Google CDN links expire: with mirroring off no gallery is
    // written, so a dead link never becomes the place's photos.
    patch = patchWithoutGallery(patch);
  } else {
    const durable = await mirrorPlacePhotos(admin, env.url, gallery);
    if (durable.length > 0) {
      patch = {
        ...patchWithoutGallery(patch),
        photos: durable.map((row) => row.publicUrl),
      };
      stored = durable;
    } else {
      patch = patchWithoutGallery(patch);
    }
  }
  const split = withoutFoundFlags(patch);
  // The version check and the write are one SQL call: a person's save that
  // landed during the synthesis or the mirror is kept, never overwritten.
  const written = await writePlace(admin, {
    mode: "update",
    id: commit.placeId,
    patch: split.profile,
    ...(commit.baseUpdatedAt ? { onlyIfUpdatedAt: commit.baseUpdatedAt } : {}),
  });
  if (!written.ok && written.code === "stale") return await keepPreviousProfile(admin, commit.placeId);
  if (!written.ok) return json({ ok: false, error: written.error }, 500);
  if (Object.keys(split.found).length > 0) {
    // The profile is already live: a failed flags write is logged, never a
    // 500 that tells Render the commit failed. The next Sync sets them again.
    const flags = await writePlace(admin, {
      mode: "update",
      id: commit.placeId,
      patch: split.found,
    });
    if (!flags.ok) console.error(`[enrich] ${commit.placeId}: found flags not stored: ${flags.error}`);
  }
  await saveGalleryAnalyses(
    admin,
    commit.placeId,
    pairedAnalyses(stored, commit.photoAnalyses),
  );
  // Mesita Families (MESITA-2891) live on places.family_keys and are written
  // on their own here. A list the operator set by hand is theirs until its
  // Reset (MESITA-2893).
  if (filled.families !== undefined) {
    const familiesOwned = owned.includes("family_keys");
    const fam = familiesOwned ? { ok: true as const } : await writePlace(admin, {
      mode: "update",
      id: commit.placeId,
      patch: { family_keys: filled.families },
    });
    if (!fam.ok) console.error(`[enrich] ${commit.placeId}: families not stored: ${fam.error}`);
    console.log(JSON.stringify({
      fn: "families",
      caller: "internal-enricher-place-write",
      placeId: commit.placeId,
      source: familiesOwned ? "operator" : "model",
      picked: filled.families ?? [],
      outcome: familiesOwned ? "kept" : fam.ok ? (filled.families ? "written" : "cleared") : "failed",
    }));
  }
  // Last, so the vector reads the profile as it is stored (MESITA-6149).
  const embedded = await embedStoredPresentation(
    admin,
    commit.placeId,
    Deno.env.get("OPENAI_KEY")?.trim(),
    "internal-enricher-place-write",
  );
  await reportCrenupSteps(
    admin,
    commit.placeId,
    enrichStepOutcomes({
      written: patch,
      embedded: embedded !== null,
      steps: commit.steps,
      gallery: { sent: gallery.length, stored: stored.length },
    }),
  );
  await recordRunCost(admin, commit.placeId, runCost, "succeeded");
  // The card's colour, from the photo the place now opens with; never a
  // claimed place's, and never the build's failure (MESITA-8097).
  await pickCardColor(admin, env.url, commit.placeId);
  await publishBuiltPlace(admin, commit.placeId);
  return json({ ok: true, placeId: commit.placeId, content_state: "ready" });
}

/** A person saved the place after the run started: the run's profile is
 *  dropped and the place leaves enriching by the stop's rule (back to ready).
 *  The write that clears it matches only a row still generating. */
async function keepPreviousProfile(admin: SupabaseClient, placeId: string): Promise<Response> {
  const { data, error } = await readPlaces(admin, "content_state, enriched_at").eq("id", placeId).maybeSingle();
  // Unread, the place stays enriching for Render's stop, which follows this 409.
  if (error) console.error(`[enrich] ${placeId}: state not read after a refused commit: ${error.message}`);
  const next = error ? null : contentStateAfterStop({
    content_state: (data?.content_state ?? null) as string | null,
    enriched_at: (data?.enriched_at ?? null) as string | null,
  });
  if (next) {
    await writePlace(admin, {
      mode: "update",
      id: placeId,
      patch: { content_state: next },
      onlyWhile: "generating",
      select: "content_state",
      selectMode: "maybeSingle",
    });
  }
  await publishBuiltPlace(admin, placeId);
  return json({
    ok: false,
    error: "The profile changed during enrichment. The previous profile was kept.",
  }, 409);
}
