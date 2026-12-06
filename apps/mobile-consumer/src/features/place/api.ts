import { z } from "zod";

import { type ActivityCursor, FIRST_ACTIVITY_PAGE, nextCursor, pagingBody } from "@/lib/activity-paging";
import { EdgeError, callEdge } from "@/lib/edge";
import { placeRowToDetail, type ResolvedTag } from "@/generated/shared/place-to-detail";
import type { PlaceDetail } from "@/generated/shared/place-detail";

const text = z.string().nullish().catch(null);
const number = z.coerce.number().nullish().catch(null);

export type Place = {
  id: string;
  name: string;
  slug: string | null;
  category: string | null;
  photo: string | null;
  phone: string | null;
  address: string | null;
  pitch: string | null;
  website: string | null;
  menuUrl: string | null;
  hours: unknown;
  timezone: string | null;
  priceLevel: number | null;
  rating: number | null;
};

const placeSchema = z
  .object({
    id: z.string(),
    name: text,
    google_name: text,
    slug: text,
    category_label: text,
    category: text,
    profile_photo: text,
    photos: z.array(z.string()).catch([]),
    phone: text,
    address: text,
    pitch: text,
    website: text,
    menu_url: text,
    hours: z.unknown().optional(),
    timezone: text,
    price_level: number,
    google_stars_overall: number,
  })
  .transform(
    (row): Place => ({
      id: row.id,
      name: row.name ?? row.google_name ?? "",
      slug: row.slug ?? null,
      category: row.category_label ?? row.category ?? null,
      photo: row.profile_photo ?? row.photos[0] ?? null,
      phone: row.phone ?? null,
      address: row.address ?? null,
      pitch: row.pitch ?? null,
      website: row.website ?? null,
      menuUrl: row.menu_url ?? null,
      hours: row.hours,
      timezone: row.timezone ?? null,
      priceLevel: row.price_level ?? null,
      rating: row.google_stars_overall ?? null,
    }),
  );

/** One place. Null when the server says it is gone. Anything else throws. */
export async function getPlace(id: string, signal?: AbortSignal): Promise<Place | null> {
  try {
    const answer = await callEdge(
      "consumer-place-get",
      { id },
      z.object({ place: placeSchema }),
      { signal },
    );
    return answer.place;
  } catch (err) {
    if (err instanceof EdgeError && err.status === 404) return null;
    throw err;
  }
}

/** The web's place profile, from the same row. Null when the server says it is gone. */
export async function getPlaceDetail(id: string, signal?: AbortSignal): Promise<PlaceDetail | null> {
  try {
    const answer = await callEdge(
      "consumer-place-get",
      { id },
      z.object({
        place: z.record(z.string(), z.unknown()),
        tags: z.array(z.object({
          slug: z.string(),
          label_es: z.string().catch(""),
          label_en: z.string().catch(""),
          facet: z.string().catch(""),
          sort_order: z.number().catch(0),
        })).catch([]),
      }),
      { signal },
    );
    return placeRowToDetail(answer.place, answer.tags satisfies ResolvedTag[]);
  } catch (err) {
    if (err instanceof EdgeError && err.status === 404) return null;
    throw err;
  }
}

/** The reasons the web sheet offers, in its order. The keys are the server's;
 *  label and prompt are catalog keys (MESITA-5833). */
export const REPORT_REASONS = [
  { key: "closed", label: "place.report.reason.closed", prompt: "place.report.prompt.closed" },
  { key: "wrong_info", label: "place.report.reason.wrong_info", prompt: "place.report.prompt.wrong_info" },
  { key: "wrong_links", label: "place.report.reason.wrong_links", prompt: "place.report.prompt.wrong_links" },
  { key: "wrong_location", label: "place.report.reason.wrong_location", prompt: "place.report.prompt.wrong_location" },
  { key: "inappropriate_photos", label: "place.report.reason.inappropriate_photos", prompt: "place.report.prompt.inappropriate_photos" },
  { key: "duplicate", label: "place.report.reason.duplicate", prompt: "place.report.prompt.duplicate" },
  { key: "other", label: "place.report.reason.other", prompt: "place.report.prompt.other" },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]["key"];

export async function reportPlace(placeId: string, reason: ReportReason, note: string): Promise<void> {
  const trimmed = note.trim();
  await callEdge(
    "consumer-place-report",
    { place_id: placeId, reason, ...(trimmed ? { note: trimmed } : {}) },
    z.object({}),
    { mutation: true },
  );
}

const suggestionSchema = z.object({
  placeId: z.string(),
  mainText: z.string(),
  secondaryText: z.string().nullish().catch(null),
  kind: z.string().nullish().catch(null),
});

/** Google places a member can add. Cities are left out: those set Search's centre. */
export async function suggestPlaces(
  input: string,
  sessionToken: string,
  near: { lat: number; lng: number } | null = null,
): Promise<{ placeId: string; mainText: string; secondaryText?: string | null }[]> {
  const answer = await callEdge(
    "consumer-places-suggest",
    // Biased to the map's point Search opened Add from (the web's /search/add?lat&lng).
    { input, sessionToken, mode: "fast", ...(near ? { lat: near.lat, lng: near.lng } : {}) },
    z.object({ predictions: z.array(suggestionSchema) }),
  );
  return answer.predictions.filter((row) => row.kind !== "location");
}

/** Whether adding a NEW place is paid (MESITA-5180). The phone never takes the
 *  payment and never points anywhere that does (MESITA-5885): while `paid`,
 *  Add is not available in the app. It reads no price. */
export type PlaceCreatePricing = { paid: boolean };

export async function getPlaceCreatePricing(signal?: AbortSignal): Promise<PlaceCreatePricing> {
  const answer = await callEdge(
    "consumer-place-create-get",
    {},
    z.object({ paid: z.boolean() }),
    { signal },
  );
  return { paid: answer.paid };
}

/** opened: the place is on Mesita (it already was, or charging is off).
 *  paid: adding it costs money, so the app cannot add it. Never a free create. */
export type CreatePlaceResult =
  | { kind: "opened"; id: string; name: string }
  | { kind: "paid" };

export async function createPlace(googlePlaceId: string): Promise<CreatePlaceResult> {
  try {
    const answer = await callEdge(
      "consumer-place-create",
      { googlePlaceId },
      z.object({ place: z.object({ id: z.string(), name: z.string().catch("") }) }),
      { mutation: true },
    );
    return { kind: "opened", id: answer.place.id, name: answer.place.name };
  } catch (err) {
    if (err instanceof EdgeError && (err.status === 402 || err.code === "payment_required")) {
      return { kind: "paid" };
    }
    throw err;
  }
}

/** What the app says while adding a place is paid (MESITA-5885): a dead end,
 *  with no link to, and no mention of, anywhere that sells it. A catalog key
 *  (MESITA-5833): the screen reads it with t(). */
export const ADD_CLOSED_LINE = "search.generate.closedLine";

const MESITA_PLACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** THE PLACE WAS OPENED (MESITA-5525, the web's usePlaceActivity): one view
 *  for Business Views, the Stats box and Social. Mesita places only: a
 *  Google-only card ("g:…") is not a row yet. Signed out, the view carries
 *  the launch's session id and no person; the server counts a reopen inside
 *  30 minutes as the same view, so sending it again is safe. */
export async function recordView(placeId: string, anonymousId: string | null): Promise<void> {
  if (!MESITA_PLACE_ID.test(placeId)) return;
  const body = { kind: "viewed", place_id: placeId, ...(anonymousId ? { anonymous_id: anonymousId } : {}) };
  await callEdge("consumer-activity-track", body, z.object({}), { mutation: true });
}

export type PlaceActivity = {
  name: string;
  kind: "saved" | "viewed";
  at: string;
};

export type PlaceActivityPage = {
  items: PlaceActivity[];
  next: string | null;
  /** The page after this one (MESITA-5994), or null at the end. */
  cursor: ActivityCursor | null;
  blocked: "private" | "minor" | "no_birth_year" | null;
};


const activitySchema = z
  .object({
    kind: z.enum(["saved", "viewed"]).catch("viewed"),
    at: z.string().catch(""),
    person: z.object({ name: z.string().nullish().catch(null) }).nullish().catch(null),
  })
  .transform((row): PlaceActivity => ({
    name: row.person?.name?.trim() || "Guest",
    kind: row.kind,
    at: row.at,
  }));

/** Who viewed or liked this place, newest first. */
export function listPlaceActivity(placeId: string, cursor: ActivityCursor = FIRST_ACTIVITY_PAGE, signal?: AbortSignal): Promise<PlaceActivityPage> {
  return callEdge(
    "consumer-activity-list",
    { place_id: placeId, ...pagingBody(cursor) },
    z.object({
      items: z.array(activitySchema).catch([]),
      next: z.string().nullish().catch(null),
      blocked: z.enum(["private", "minor", "no_birth_year"]).nullish().catch(null),
    }),
    { signal },
  ).then((answer) => ({
    items: answer.items,
    next: answer.next ?? null,
    cursor: nextCursor(cursor, answer.next ?? null, answer.items.length),
    blocked: answer.blocked ?? null,
  }));
}
