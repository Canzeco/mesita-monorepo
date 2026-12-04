import * as WebBrowser from "expo-web-browser";
import { z } from "zod";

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

/** The reasons the web sheet offers, in its order. The keys are the server's. */
export const REPORT_REASONS = [
  { key: "closed", label: "Permanently closed", prompt: "Anything to add? (optional)" },
  { key: "wrong_info", label: "Wrong information", prompt: "What's wrong? (optional)" },
  { key: "wrong_links", label: "Wrong or broken link", prompt: "Which link? Instagram, Facebook, website, menu…" },
  { key: "wrong_location", label: "Wrong location", prompt: "Anything to add? (optional)" },
  { key: "inappropriate_photos", label: "Inappropriate photos", prompt: "Anything to add? (optional)" },
  { key: "duplicate", label: "Duplicate place", prompt: "Anything to add? (optional)" },
  { key: "other", label: "Something else", prompt: "Tell us what's wrong" },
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

/** What adding a NEW place costs (MESITA-5180). The phone never takes the
 *  payment: while `paid`, Add goes to mesita.ai's Add flow in the browser. */
export type PlaceCreatePricing = { paid: boolean; priceCents: number; currency: "usd" };

export async function getPlaceCreatePricing(signal?: AbortSignal): Promise<PlaceCreatePricing> {
  const answer = await callEdge(
    "consumer-place-create-get",
    {},
    z.object({ paid: z.boolean(), price_cents: z.coerce.number(), currency: z.literal("usd").catch("usd") }),
    { signal },
  );
  return { paid: answer.paid, priceCents: answer.price_cents, currency: answer.currency };
}

/** opened: the place is on Mesita (it already was, or charging is off).
 *  web: adding it costs money, so the guest adds it on mesita.ai. Never a free create. */
export type CreatePlaceResult =
  | { kind: "opened"; id: string; name: string }
  | { kind: "web"; priceCents: number | null };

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
      const cents = Number(err.body.price_cents);
      return { kind: "web", priceCents: Number.isFinite(cents) ? cents : null };
    }
    throw err;
  }
}


/** mesita.ai's Add flow (the web's /search/add), leaning to the map's point. */
export function webAddUrl(near: { lat: number; lng: number } | null = null, q = ""): string {
  const params = [near ? `lat=${near.lat}&lng=${near.lng}` : "", q.trim() ? `q=${encodeURIComponent(q.trim())}` : ""].filter(Boolean).join("&");
  return params ? `https://mesita.ai/search/add?${params}` : "https://mesita.ai/search/add";
}

/** The in-app browser, as the app opens every mesita.ai page it has no screen for. */
export function openWebAdd(near: { lat: number; lng: number } | null = null, q = ""): void {
  WebBrowser.openBrowserAsync(webAddUrl(near, q)).catch(() => undefined);
}

export const WEB_ADD_LABEL = "Add places on mesita.ai";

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
export function listPlaceActivity(placeId: string, before?: string, signal?: AbortSignal): Promise<PlaceActivityPage> {
  return callEdge(
    "consumer-activity-list",
    { place_id: placeId, ...(before ? { before } : {}) },
    z.object({
      items: z.array(activitySchema).catch([]),
      next: z.string().nullish().catch(null),
      blocked: z.enum(["private", "minor", "no_birth_year"]).nullish().catch(null),
    }),
    { signal },
  ).then((answer) => ({
    items: answer.items,
    next: answer.next ?? null,
    blocked: answer.blocked ?? null,
  }));
}
