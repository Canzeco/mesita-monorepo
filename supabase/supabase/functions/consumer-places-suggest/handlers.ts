// consumer-places-suggest's three Google reads. Two are selection-time
// (MESITA-2987, moved out of _shared/discovery/name-pipeline.ts), one Details
// call per pick, never per keystroke: runLocationAnchor (the Location anchor)
// and runPlacePreview (the Generate dialog's place preview). runAddressSearch
// (MESITA-6914) is the saved-address search: one Autocomplete call per request.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../_shared/core/http.ts";
import { loadEnrichmentConfigStrict } from "../_shared/enrich/enrichment-config.ts";
import { previewAddVerdict } from "../_shared/places/consumer-create-verdict.ts";
import { consumePreviewQuota } from "../_shared/places/create-quota.ts";
import {
  classifyGoogleError,
  fetchLocationAnchor,
  fetchPlacePreview,
  friendlyGoogleError,
  GOOGLE_PLACES_AUTOCOMPLETE_URL,
  readGooglePlacesKey,
  stripPlacesPrefix,
} from "../_shared/integrations/google/google-places.ts";
import { googleFetch } from "../_shared/integrations/google/google-fetch.ts";
import { applyPlacesAutocompleteRegion } from "../_shared/discovery/sourcing.ts";

/**
 * Selection-time anchor read for a picked Location (consumed by the map
 * anchor, MESITA-1405): ONE Location-shaped Details call per pick, never
 * per keystroke. Errors carry real statuses (MESITA-2855): the client's
 * invokeEF reads the body of a non-2xx reply, so nothing is swallowed.
 */
export async function runLocationAnchor(
  rawPlaceId: string,
  sessionToken?: string,
): Promise<Response> {
  const keyRes = readGooglePlacesKey();
  if (!keyRes.ok) return keyRes.response;
  const placeId = stripPlacesPrefix(rawPlaceId.trim());
  if (!placeId) return json({ ok: false, error: "Missing anchorPlaceId" }, 400);
  const res = await fetchLocationAnchor(placeId, keyRes.key, sessionToken);
  if (!res.ok) {
    return res.reason === "not_found"
      ? json({ ok: false, code: "anchor_not_found", error: "Couldn't find that location." }, 404)
      : json({
        ok: false,
        code: "google_unreachable",
        error: "Couldn't resolve that location right now.",
      }, 502);
  }
  return json({ ok: true, anchor: res.anchor });
}

/**
 * The Generate dialog's Google preview (MESITA-2941): one Details call and
 * one photo per dialog open, so a guest sees the photo, category and stars
 * of the place before they create it, and `addable`: whether this guest may
 * add it (MESITA-4681). Errors carry real statuses like the anchor read; the
 * dialog turns Generate off only on a refusal; Create applies the same gates.
 */
export async function runPlacePreview(
  rawPlaceId: string,
  admin: SupabaseClient,
  consumerId: string | null,
): Promise<Response> {
  const keyRes = readGooglePlacesKey();
  if (!keyRes.ok) return keyRes.response;
  const placeId = stripPlacesPrefix(rawPlaceId.trim());
  if (!placeId) return json({ ok: false, error: "Missing previewPlaceId" }, 400);
  // MESITA-5180 (M3): a signed-in guest's preview is one Google Details call
  // before any payment, so it counts against the 24 h preview meter
  // (create-quota.ts), whatever its verdict. Adds have their own daily limit.
  const config = await loadEnrichmentConfigStrict(admin);
  if (consumerId) {
    const quota = await consumePreviewQuota(
      admin,
      consumerId,
      placeId,
      config.enrichConsumerCreatesPerDay,
    );
    if (!quota.ok) return quota.response;
  }
  const res = await fetchPlacePreview(placeId, keyRes.key);
  if (!res.ok) {
    return res.reason === "not_found"
      ? json({ ok: false, code: "preview_not_found", error: "Couldn't find that place on Google." }, 404)
      : json({
        ok: false,
        code: "google_unreachable",
        error: "Couldn't load that place right now.",
      }, 502);
  }
  // May this guest add it? The same gates Create applies (MESITA-4681). The
  // preview shows the place either way; only Generate follows `addable`.
  const { primaryType: _p, types: _t, ...shown } = res.preview;
  const addable = await previewAddVerdict(
    admin,
    consumerId,
    res.preview,
    config,
  );
  return json({ ok: true, preview: shown, addable });
}

/**
 * Save an address's search (MESITA-6914): ONE Autocomplete (New) call per
 * rested term, street addresses only (no places, no cities), biased to the
 * guest's point. The pick ends the billing session with the anchor read
 * above (same `sessionToken`), so a search costs one Details call.
 */
export const ADDRESS_TYPES = ["street_address", "premise", "subpremise", "route", "intersection"] as const;

export async function runAddressSearch(
  input: string,
  sessionToken: string | undefined,
  origin: { lat: number; lng: number } | null,
): Promise<Response> {
  const keyRes = readGooglePlacesKey();
  if (!keyRes.ok) return keyRes.response;
  const term = input.trim().slice(0, 200);
  if (term.length < 2) return json({ ok: true, addresses: [] });
  const body: Record<string, unknown> = { input: term, includedPrimaryTypes: [...ADDRESS_TYPES] };
  const token = typeof sessionToken === "string" ? sessionToken.trim() : "";
  if (token) body.sessionToken = token;
  applyPlacesAutocompleteRegion(body, origin);
  try {
    const r = await googleFetch(GOOGLE_PLACES_AUTOCOMPLETE_URL, { apiKey: keyRes.key, body });
    if (!r.ok) {
      const text = await r.text();
      const code = classifyGoogleError(r.status, text);
      return json({ ok: false, code, error: friendlyGoogleError(code, r.status, text) }, 502);
    }
    const data = (await r.json()) as {
      suggestions?: Array<{
        placePrediction?: {
          placeId?: string;
          structuredFormat?: { mainText?: { text?: string }; secondaryText?: { text?: string } };
          text?: { text?: string };
        };
      }>;
    };
    const addresses = (data.suggestions ?? [])
      .map((s) => s.placePrediction)
      .filter((p): p is NonNullable<typeof p> => !!p?.placeId)
      .map((p) => ({
        placeId: stripPlacesPrefix(p.placeId ?? ""),
        mainText: p.structuredFormat?.mainText?.text ?? p.text?.text ?? "",
        secondaryText: p.structuredFormat?.secondaryText?.text ?? "",
      }))
      .filter((a) => a.placeId && a.mainText)
      .slice(0, 8);
    return json({ ok: true, addresses });
  } catch (err) {
    console.error("[consumer-places-suggest] address search unreachable:", err instanceof Error ? err.message : String(err));
    return json({ ok: false, code: "google_unreachable", error: "Search is unavailable right now. Try again." }, 502);
  }
}
