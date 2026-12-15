// The Google identity spine, mapped to the one write. Category stays out: a
// Google type slug is not a Mesita category. Photo links are fetched separately
// and copied into storage by the write.

import { openaiParams } from "./openai-params.ts";
import { deadline } from "./timeout.ts";
import { charge, openaiUsd } from "./cost.ts";
import {
  channelFromUrl,
  priceLevelFromGoogle,
  type GooglePriceRange,
} from "./channels.ts";
import { weeklyHoursFromPeriods, type GooglePeriod } from "./hours.ts";

const FIELD_MASK = [
  "id",
  "displayName",
  "primaryType",
  "formattedAddress",
  "addressComponents",
  "location",
  "nationalPhoneNumber",
  "internationalPhoneNumber",
  "websiteUri",
  "googleMapsUri",
  "priceLevel",
  "priceRange",
  "rating",
  "userRatingCount",
  "businessStatus",
  "editorialSummary",
  "generativeSummary",
  "regularOpeningHours",
  "photos",
].join(",");

/** Google's businessStatus values the profile stores as business_state. */
const BUSINESS_STATES = new Set([
  "OPERATIONAL",
  "CLOSED_TEMPORARILY",
  "CLOSED_PERMANENTLY",
]);

/** The Place Details fields FIELD_MASK asks for. */
export type GooglePlace = {
  id?: string;
  displayName?: { text?: string };
  primaryType?: string;
  formattedAddress?: string;
  addressComponents?: { types?: string[]; longText?: string; shortText?: string }[];
  location?: { latitude?: number; longitude?: number };
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  websiteUri?: string;
  googleMapsUri?: string;
  priceLevel?: string;
  priceRange?: GooglePriceRange;
  rating?: number;
  userRatingCount?: number;
  businessStatus?: string;
  editorialSummary?: { text?: string };
  generativeSummary?: { overview?: { text?: string } };
  regularOpeningHours?: {
    periods?: GooglePeriod[];
  };
  /** Not in FIELD_MASK and never read: the review list is Apify's (Sync). */
  reviews?: {
    authorAttribution?: { displayName?: string };
    rating?: number;
    text?: { text?: string };
    originalText?: { text?: string };
    relativePublishTimeDescription?: string;
  }[];
  photos?: { name?: string }[];
};

/** The spine, or why the listing cannot be a profile. `description` is
 *  Google's own summary, capped; `facts` is the text a generated description
 *  grounds on. */
export type GoogleSpine =
  | {
      ok: true;
      description: string | null;
      facts: string;
      patch: Record<string, unknown>;
    }
  | { ok: false; error: string };

function httpUrl(value: string | undefined): string | null {
  const url = value?.trim() ?? "";
  return url.startsWith("https://") || url.startsWith("http://") ? url : null;
}

/** Maps Place Details to the profile patch. A listing with no name,
 *  coordinates or address is not a profile. */
export function profileFromGoogle(
  details: GooglePlace,
  requestedId: string,
): GoogleSpine {
  const name = details.displayName?.text?.trim() ?? "";
  if (!name)
    return { ok: false, error: "Place has no display name on Google." };
  const lat = details.location?.latitude;
  const lng = details.location?.longitude;
  if (typeof lat !== "number" || typeof lng !== "number") {
    return { ok: false, error: "Place has no coordinates on Google." };
  }
  const address = details.formattedAddress?.trim() ?? "";
  if (!address) return { ok: false, error: "Place has no address on Google." };

  const editorial = details.editorialSummary?.text?.trim() ?? "";
  const generative = details.generativeSummary?.overview?.text?.trim() ?? "";
  const description = capPresentation(editorial || generative);
  const country = details.addressComponents?.find((row) => row.types?.includes("country"))?.longText ?? null;
  const phone = internationalPhone(details, country) ?? "";
  const channel = channelFromUrl(details.websiteUri);
  const website = channel?.key === "website_url" ? channel.url : null;
  const placeId = (details.id ?? requestedId).trim();
  const maps =
    httpUrl(details.googleMapsUri) ??
    `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}`;
  const business = details.businessStatus?.trim().toUpperCase() ?? "";

  const patch: Record<string, unknown> = {
    google_name: name.slice(0, 80),
    address,
    lat,
    lng,
    google_maps_url: maps,
    google_found: true,
    google_address: {
      formattedAddress: address,
      location: { latitude: lat, longitude: lng },
      addressComponents: details.addressComponents ?? [],
    },
  };
  if (phone) patch.phone = phone;
  // The link only. Instagram Found and Facebook Found are Sync's, after it
  // checks the link (MESITA-3247).
  if (channel) patch[channel.key] = channel.url;
  const price = priceLevelFromGoogle(details.priceLevel, details.priceRange);
  if (price) patch.price_level = price;
  if (
    typeof details.rating === "number" &&
    details.rating >= 0 &&
    details.rating <= 5
  ) {
    patch.google_stars_overall = details.rating;
  }
  if (
    Number.isInteger(details.userRatingCount) &&
    (details.userRatingCount ?? 0) >= 0
  ) {
    patch.google_review_count = details.userRatingCount;
  }
  if (BUSINESS_STATES.has(business)) {
    patch.business_state = business;
    patch.business_state_at = new Date().toISOString();
  }
  const hours = weeklyHoursFromPeriods(details.regularOpeningHours?.periods);
  if (hours) patch.hours = hours;
  // closes_at needs the place's zone, which the Time Zone call gives after
  // this (buildEnrichment sets it with closesAtFromPeriods).
  // Places returns at most five reviews. The review list is Apify's, written
  // by buildEnrichment. Copying these five would be the list the guest sees.
  if (editorial) patch.pitch = capPresentation(editorial);
  if (generative) patch.story = capPresentation(generative);

  const componentFacts = (details.addressComponents ?? []).flatMap((row) => {
    const key = (row.types ?? []).find((type) => type && type !== "political");
    const value = row.longText?.trim() ?? "";
    return key && value ? [`${key}: ${value}`] : [];
  });
  const facts = [
    `Name: ${name}`,
    `formattedAddress: ${address}`,
    ...componentFacts,
    phone ? `Phone: ${phone}` : "",
    website ? `Website: ${website}` : "",
    channel && channel.key !== "website_url" ? `Link: ${channel.url}` : "",
    typeof details.rating === "number"
      ? `Google rating: ${details.rating}`
      : "",
    description ? `Google summary: ${description}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return { ok: true, description, facts, patch };
}

// Twin of internationalPhone in supabase _shared/enrich/enrich-google-basics-normalizers.ts:
// the phone always carries the country code; a bare national number is kept
// only when the place's country calling code is known.
const COUNTRY_CALLING_CODES: Record<string, string> = {
  "México": "+52",
  "Mexico": "+52",
};

function internationalPhone(
  details: { internationalPhoneNumber?: string; nationalPhoneNumber?: string },
  country: string | null,
): string | null {
  const intl = details.internationalPhoneNumber?.trim();
  if (intl) return intl.startsWith("+") ? intl : `+${intl}`;
  const national = details.nationalPhoneNumber?.trim();
  if (!national) return null;
  if (national.startsWith("+")) return national;
  const code = country ? COUNTRY_CALLING_CODES[country] : undefined;
  return code ? `${code} ${national}` : null;
}

/** The place's IANA zone from the Time Zone API. A failed or silent call is no
 *  zone, never a failed run. */
export async function fetchTimezone(
  lat: number,
  lng: number,
  apiKey: string,
): Promise<string | null> {
  try {
    const stamp = Math.floor(Date.now() / 1000);
    const res = await fetch(
      `https://maps.googleapis.com/maps/api/timezone/json?location=${lat},${lng}&timestamp=${stamp}&key=${encodeURIComponent(apiKey)}`,
      { signal: deadline() },
    );
    if (!res.ok) return null;
    const body = (await res.json().catch(() => null)) as {
      status?: string;
      timeZoneId?: string;
    } | null;
    return body?.status === "OK" && body.timeZoneId ? body.timeZoneId : null;
  } catch {
    return null;
  }
}

const PHOTO_CAP = 10;

/** `cap` as a whole number between 0 and PHOTO_CAP. */
function photoLimit(cap: number): number {
  return Math.min(PHOTO_CAP, Math.max(0, Math.floor(cap)));
}

/** The distinct https photo links in Google's media answers, at most `cap`. */
export function photoUris(
  bodies: { photoUri?: string }[],
  cap = PHOTO_CAP,
): string[] {
  const limit = photoLimit(cap);
  const out: string[] = [];
  for (const body of bodies) {
    if (out.length >= limit) break;
    const uri = body.photoUri?.trim() ?? "";
    if (!uri.startsWith("https://") || out.includes(uri)) continue;
    out.push(uri);
  }
  return out;
}

/** Resolves the first `cap` Google photo names to their image links. A photo
 *  whose media call fails is skipped. */
export async function fetchGooglePhotoUrls(
  photos: { name?: string }[] | undefined,
  apiKey: string,
  cap = PHOTO_CAP,
): Promise<string[]> {
  const limit = photoLimit(cap);
  const names = (photos ?? [])
    .map((photo) => photo.name?.trim() ?? "")
    .filter(Boolean)
    .slice(0, limit);
  const bodies = await Promise.all(
    names.map(async (name) => {
      const res = await fetch(
        `https://places.googleapis.com/v1/${name}/media?maxHeightPx=1600&skipHttpRedirect=true`,
        { headers: { "X-Goog-Api-Key": apiKey }, signal: deadline() },
      ).catch(() => null);
      if (!res?.ok) return {};
      return (await res.json().catch(() => ({}))) as { photoUri?: string };
    }),
  );
  return photoUris(bodies, limit);
}

/** Place Details (Places API New, es-MX) for one Google place id. Throws when
 *  Google refuses it. */
export async function fetchGooglePlace(
  googlePlaceId: string,
  apiKey: string,
): Promise<GooglePlace> {
  const url = `https://places.googleapis.com/v1/places/${encodeURIComponent(googlePlaceId)}?languageCode=es-MX&regionCode=MX`;
  const res = await fetch(url, {
    headers: { "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": FIELD_MASK },
    signal: deadline(),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `Google rejected the place (${res.status}). ${text.slice(0, 160)}`,
    );
  }
  return (await res.json()) as GooglePlace;
}

const DESCRIBE_MODEL = "gpt-6-luna";

/** A description OpenAI writes from the spine's facts, used only when Google
 *  has no summary. Throws when OpenAI refuses the call. */
export async function describeFromFacts(
  facts: string,
  apiKey: string,
): Promise<string> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: DESCRIBE_MODEL,
      ...openaiParams(DESCRIBE_MODEL, { temperature: 0.2 }),
      messages: [
        {
          role: "system",
          content:
            "Write a place description in English from the facts given. Use only those facts. Do not invent hours, prices, or a menu. At most 500 characters.",
        },
        { role: "user", content: facts },
      ],
    }),
    signal: deadline(),
  });
  const body = (await res.json().catch(() => null)) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    error?: { message?: string };
  } | null;
  charge("openai", openaiUsd(DESCRIBE_MODEL, body?.usage), `describe ${DESCRIBE_MODEL}`);
  if (!res.ok)
    throw new Error(
      body?.error?.message ||
        `OpenAI did not write a description (${res.status})`,
    );
  return capPresentation(body?.choices?.[0]?.message?.content ?? "") ?? "";
}

/** Guest Presentation ceiling. Same number as ENRICH_FIELD_LIMITS.description
 *  (2000, MESITA-2739): pitch and story are the write's Google fallback
 *  Presentation, so a lower number here cut stored Presentations. The twin
 *  fixture pins both (MESITA-2989). */
export const PRESENTATION_MAX = 2000;

const SENTENCE_END = /[.!?…](?=[\s"”'’)\]]|$)/g;
const MIN_KEEP = 0.4;

/** `text` cut to PRESENTATION_MAX at the last full sentence, else at a word
 *  with an ellipsis, never mid-word (MESITA-2641); blank is null. The twin of
 *  supabase _shared/discovery/presentation-cap.ts, pinned by twins.test.ts. */
export function capPresentation(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  if (t.length <= PRESENTATION_MAX) return t;
  const head = t.slice(0, PRESENTATION_MAX);
  let end = -1;
  for (const m of head.matchAll(SENTENCE_END)) end = (m.index ?? -1) + 1;
  if (end >= PRESENTATION_MAX * MIN_KEEP) return head.slice(0, end).trimEnd();
  const room = t.slice(0, PRESENTATION_MAX - 1);
  const space = room.lastIndexOf(" ");
  const cut =
    space >= PRESENTATION_MAX * MIN_KEEP ? room.slice(0, space) : room;
  return `${cut.replace(/[\s,;:–—-]+$/, "")}…`;
}
