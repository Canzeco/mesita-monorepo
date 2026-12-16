// Shared helpers for Google Places API (New) calls. Every Mesita EF that
// hits Google Places does the same three things — read the GMP_KEY
// secret, classify the response body into an error code, and translate
// that code into operator-friendly copy. Error classification lives in
// google-places-errors.ts; re-exported here so existing imports keep working.
//
// Autocomplete / Text Search / Place Details live in the Name pipeline
// (`_shared/discovery/name-pipeline-google.ts`), `internal-places-discover`,
// and the other product modules that import here.

import { json } from "../../core/http.ts";
import { googleFetch } from "./google-fetch.ts";
import { errorMessage } from "../../core/errors.ts";

export {
  classifyGoogleError,
  friendlyGoogleError,
  googleErrorFromResponse,
} from "./google-places-errors.ts";

// Cloud secret is GMP_KEY; SUPA_GMP_KEY is the legacy name, kept as a fallback
// for environments that haven't been renamed yet.

/**
 * The Google Places key from GMP_KEY (SUPA_GMP_KEY fallback), trimmed, or
 * null when neither is set. For callers that shape their own "no key" reply;
 * request handlers that want the standard envelope use readGooglePlacesKey.
 */
export function googlePlacesKeyOrNull(
  env: { get(name: string): string | undefined } = Deno.env,
): string | null {
  return (env.get("GMP_KEY") ?? env.get("SUPA_GMP_KEY") ?? "").trim() || null;
}

// Endpoint URLs for the Places (New) surfaces we use.
export const GOOGLE_PLACES_AUTOCOMPLETE_URL =
  "https://places.googleapis.com/v1/places:autocomplete";
export const GOOGLE_PLACES_TEXT_SEARCH_URL =
  "https://places.googleapis.com/v1/places:searchText";
export const GOOGLE_PLACES_DETAILS_BASE =
  "https://places.googleapis.com/v1/places";

/** Places (New) ids may arrive as the resource name `places/ChIJ…`; keep the id. */
export function stripPlacesPrefix(id: string): string {
  return id.startsWith("places/") ? id.slice("places/".length) : id;
}

/** The code of a Google answer that the Place ID no longer exists (MESITA-7107). */
export const GOOGLE_ID_GONE = "google_id_gone";

/** Did Google say this Place ID no longer exists? A 404, or its 400 that names
 *  the Place ID; a 400 about the key or the request is not that. */
export function googleIdGone(status: number, text: string): boolean {
  return status === 404 ||
    (status === 400 && /place id[^.]*(no longer valid|not valid|invalid)|invalid[^.]*place id/i.test(text));
}

// Reads GMP_KEY (SUPA_GMP_KEY fallback), returning a typed error envelope when
// missing so the EF can early-return. Wire status is always 200 — supabase-js's
// invoke helper swallows non-2xx bodies and surfaces a generic message, hiding
// the real problem from operators.
export function readGooglePlacesKey():
  | { ok: true; key: string }
  | { ok: false; response: Response } {
  const key = googlePlacesKeyOrNull();
  if (!key) {
    return {
      ok: false,
      response: json({
        ok: false,
        code: "server_missing_key",
        error:
          "Mesita backend isn't configured for Google Places. Tell support — they need to set GMP_KEY.",
      }),
    };
  }
  return { ok: true, key };
}

// Location-shaped Place Details read (MESITA-1403): coordinates + viewport,
// nothing else. Fired once per PICK of a Location row in the searchbar —
// never per keystroke — so the map anchor (MESITA-1405) knows where to land
// and how wide the camera should open. A city has no rating, primaryType or
// businessStatus to ask for; the place-shaped mask below would bill a higher
// SKU for fields that do not exist on a locality.
//
// The miss is tagged (MESITA-2855): `not_found` when Google rejects or has no
// such id (400 INVALID_ARGUMENT, 404) or the place has no coordinates — a
// retry can't help — and `upstream` for any other failure, which can.
type LocationAnchor = {
  lat: number;
  lng: number;
  viewport: {
    low: { lat: number; lng: number };
    high: { lat: number; lng: number };
  } | null;
};

type LocationAnchorResult =
  | { ok: true; anchor: LocationAnchor }
  | { ok: false; reason: "not_found" | "upstream" };

// The pick closes the Autocomplete session (MESITA-6225): Google bills a
// session once, as Autocomplete requests plus the Details call that carries
// the same `sessionToken`. Without it every keystroke and the pick bill apart.
export async function fetchLocationAnchor(
  placeId: string,
  apiKey: string,
  sessionToken?: string,
): Promise<LocationAnchorResult> {
  try {
    const token = typeof sessionToken === "string" ? sessionToken.trim() : "";
    const query = token ? `?sessionToken=${encodeURIComponent(token)}` : "";
    const r = await googleFetch(
      `${GOOGLE_PLACES_DETAILS_BASE}/${encodeURIComponent(placeId)}${query}`,
      { apiKey, fieldMask: "location,viewport" },
    );
    if (!r.ok) {
      return { ok: false, reason: r.status === 400 || r.status === 404 ? "not_found" : "upstream" };
    }
    const d = (await r.json()) as {
      location?: { latitude?: number; longitude?: number };
      viewport?: {
        low?: { latitude?: number; longitude?: number };
        high?: { latitude?: number; longitude?: number };
      };
    };
    const lat = d.location?.latitude;
    const lng = d.location?.longitude;
    if (typeof lat !== "number" || typeof lng !== "number") {
      return { ok: false, reason: "not_found" };
    }
    const vp = d.viewport;
    const viewport = typeof vp?.low?.latitude === "number" &&
        typeof vp?.low?.longitude === "number" &&
        typeof vp?.high?.latitude === "number" &&
        typeof vp?.high?.longitude === "number"
      ? {
        low: { lat: vp.low.latitude, lng: vp.low.longitude },
        high: { lat: vp.high.latitude, lng: vp.high.longitude },
      }
      : null;
    return { ok: true, anchor: { lat, lng, viewport } };
  } catch (err) {
    console.error(
      "[google-places] location anchor unreachable:",
      errorMessage(err),
    );
    return { ok: false, reason: "upstream" };
  }
}

// The Generate dialog's preview (MESITA-2941, Pato: "pull google details and
// display hero image … i don't want false positives, people adding the wrong
// place"). ONE Details call when the dialog opens, plus one photo media call
// for the first photo, never per keystroke. Nothing is stored: the photo URI
// is Google's own short-lived link and its author rides along for the credit
// line Google requires.
export type PlacePreview = {
  name: string;
  address: string | null;
  category: string | null;
  rating: number | null;
  reviewCount: number | null;
  photoUrl: string | null;
  photoAuthor: string | null;
  mapsUrl: string | null;
  /** Google's types, for the add verdict (MESITA-4681); the dialog never shows them. */
  primaryType: string | null;
  types: string[];
  /** MESITA-6354: the place's country (ISO alpha-2, upper case), from its
   *  address: the add is priced in it (Admin › Pricing). */
  country?: string | null;
};

/** What tells two listings apart (places/same-place.ts). Never sent to a client. */
export type PreviewListing = { id: string; name: string; lat: number | null; lng: number | null; address: string | null; phone: string | null };

type PlacePreviewResult =
  | { ok: true; preview: PlacePreview; listing: PreviewListing }
  | { ok: false; reason: "not_found" | "upstream" };

const PREVIEW_FIELD_MASK = [
  "id",
  "location",
  "internationalPhoneNumber",
  "displayName",
  "formattedAddress",
  "shortFormattedAddress",
  "primaryTypeDisplayName",
  "primaryType",
  "types",
  "rating",
  "userRatingCount",
  "photos",
  "googleMapsUri",
  "addressComponents",
].join(",");

export async function fetchPlacePreview(
  placeId: string,
  apiKey: string,
): Promise<PlacePreviewResult> {
  try {
    const r = await googleFetch(
      `${GOOGLE_PLACES_DETAILS_BASE}/${encodeURIComponent(placeId)}`,
      { apiKey, fieldMask: PREVIEW_FIELD_MASK },
    );
    if (!r.ok) {
      return { ok: false, reason: r.status === 400 || r.status === 404 ? "not_found" : "upstream" };
    }
    const d = (await r.json()) as {
      id?: string;
      location?: { latitude?: number; longitude?: number };
      internationalPhoneNumber?: string;
      displayName?: { text?: string };
      formattedAddress?: string;
      shortFormattedAddress?: string;
      primaryTypeDisplayName?: { text?: string };
      primaryType?: string;
      types?: string[];
      rating?: number;
      userRatingCount?: number;
      googleMapsUri?: string;
      addressComponents?: { shortText?: string; types?: string[] }[];
      photos?: {
        name?: string;
        authorAttributions?: { displayName?: string }[];
      }[];
    };
    const name = d.displayName?.text?.trim();
    if (!name) return { ok: false, reason: "not_found" };
    const first = d.photos?.[0];
    let photoUrl: string | null = null;
    if (first?.name) {
      // A failed photo still answers the preview: the facts are the point.
      try {
        const pr = await googleFetch(
          `https://places.googleapis.com/v1/${first.name}/media?maxWidthPx=1200&skipHttpRedirect=true`,
          { apiKey },
        );
        if (pr.ok) {
          photoUrl = ((await pr.json()) as { photoUri?: string }).photoUri ?? null;
        }
      } catch {
        photoUrl = null;
      }
    }
    return {
      ok: true,
      preview: {
        name,
        address: d.formattedAddress || d.shortFormattedAddress || null,
        category: d.primaryTypeDisplayName?.text ?? null,
        rating: typeof d.rating === "number" ? d.rating : null,
        reviewCount: typeof d.userRatingCount === "number" ? d.userRatingCount : null,
        photoUrl,
        photoAuthor: photoUrl
          ? first?.authorAttributions?.[0]?.displayName ?? null
          : null,
        mapsUrl: d.googleMapsUri ?? null,
        primaryType: d.primaryType ?? null,
        types: Array.isArray(d.types) ? d.types : [],
        country: d.addressComponents?.find((c) => c.types?.includes("country"))?.shortText?.toUpperCase() ?? null,
      },
      listing: {
        id: d.id?.trim() || placeId,
        name,
        lat: d.location?.latitude ?? null,
        lng: d.location?.longitude ?? null,
        address: d.formattedAddress ?? null,
        phone: d.internationalPhoneNumber ?? null,
      },
    };
  } catch (err) {
    console.error(
      "[google-places] place preview unreachable:",
      errorMessage(err),
    );
    return { ok: false, reason: "upstream" };
  }
}
