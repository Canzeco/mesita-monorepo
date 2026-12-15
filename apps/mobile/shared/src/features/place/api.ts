import { z } from "zod";

import { type ActivityCursor, FIRST_ACTIVITY_PAGE, nextCursor, pagingBody } from "@/lib/activity-paging";
import { EdgeError, callEdge } from "@/lib/edge";
import { placeMoneyFrom, placeRowToDetail, type ResolvedTag } from "@/generated/shared/place-to-detail";
import type { PlaceDetail } from "@/generated/shared/place-detail";

import { rememberCreatedPlace } from "./created";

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

/** The web's place profile, from the same row, and its slug for a shared
 *  link. Null when the server says it is gone. */
export async function getPlaceDetail(id: string, signal?: AbortSignal): Promise<(PlaceDetail & { slug: string | null }) | null> {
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
    const slug = typeof answer.place.slug === "string" && answer.place.slug ? answer.place.slug : null;
    return { ...placeRowToDetail(answer.place, answer.tags satisfies ResolvedTag[]), slug };
  } catch (err) {
    if (err instanceof EdgeError && err.status === 404) return null;
    throw err;
  }
}

const suggestionSchema = z.object({
  placeId: z.string(),
  mainText: z.string(),
  secondaryText: z.string().nullish().catch(null),
  kind: z.string().nullish().catch(null),
});

/** Google places anyone can add, no account needed (MESITA-6761). Cities are left out: those set Search's centre. */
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
    { noAccount: true },
  );
  return answer.predictions.filter((row) => row.kind !== "location");
}

/** opened: the place is on Mesita (it already was, or charging is off).
 *  paid: adding it costs money: the paid add takes over (place-create.ts,
 *  MESITA-6289). Never a free create. */
export type CreatePlaceResult =
  /** `building`: its first build runs, about two minutes (MESITA-6926). */
  | { kind: "opened"; id: string; name: string; building?: true }
  | { kind: "paid"; priceCents: number | null };

export async function createPlace(googlePlaceId: string): Promise<CreatePlaceResult> {
  try {
    const answer = await callEdge(
      "consumer-place-create",
      { googlePlaceId },
      z.object({ place: z.object({ id: z.string(), name: z.string().catch(""), state: z.string().nullish().catch(null) }) }),
      { mutation: true },
    );
    // The lists that drew its Google card draw the Mesita card from now on.
    rememberCreatedPlace(googlePlaceId, answer.place.id);
    const building = answer.place.state === "building";
    return { kind: "opened", id: answer.place.id, name: answer.place.name, ...(building ? { building: true as const } : {}) };
  } catch (err) {
    if (err instanceof EdgeError && (err.status === 402 || err.code === "payment_required")) {
      const cents = err.body.price_cents;
      return { kind: "paid", priceCents: typeof cents === "number" && Number.isFinite(cents) && cents > 0 ? cents : null };
    }
    throw err;
  }
}

/** A new place builds for about two minutes (MESITA-6926): asks the same
 *  get-or-create door every 3 s until it is built ("built"), 5 minutes pass
 *  ("slow") or `alive` turns false ("stopped"). A failed ask asks again. */
export async function waitPlaceBuilt(googlePlaceId: string, alive: () => boolean = () => true): Promise<"built" | "slow" | "stopped"> {
  const since = Date.now();
  for (;;) {
    await new Promise((done) => setTimeout(done, 3_000));
    if (!alive()) return "stopped";
    const again = await createPlace(googlePlaceId).catch(() => null);
    if (!alive()) return "stopped";
    if (again?.kind === "opened" && !again.building) return "built";
    if (Date.now() - since >= 5 * 60_000) return "slow";
  }
}

const MESITA_PLACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** THE PLACE WAS OPENED (MESITA-5525, the web's usePlaceActivity): one view
 *  for Business Views, the Stats box and Social. Mesita places only: a
 *  Google-only card ("g:…") is not a row yet. Signed out, the view carries
 *  the launch's session id and no person; the server counts a reopen inside
 *  30 minutes as the same view, so sending it again is safe. */
export async function recordView(
  placeId: string,
  anonymousId: string | null,
  at: { lat: number; lng: number } | null = null,
): Promise<void> {
  if (!MESITA_PLACE_ID.test(placeId)) return;
  const body = {
    kind: "viewed",
    place_id: placeId,
    // Where the view happened (MESITA-2853): the phone's fix, if it has one.
    ...(at ? { lat: at.lat, lng: at.lng } : {}),
    ...(anonymousId ? { anonymous_id: anonymousId } : {}),
  };
  // The answer's `enriching` (a Rebuild running) is not read: guests never
  // see a build (MESITA-6926).
  await callEdge("consumer-activity-track", body, z.object({}).passthrough(), { mutation: true });
}

/** The place's offer and the guest's credit there, read fresh (the web's
 *  usePlaceVouchers, consumer-vouchers-list): the place read may be old and
 *  the guest's credit changes. Undefined when the place sells nothing. */
export async function getPlaceMoney(placeId: string, signal?: AbortSignal): Promise<PlaceDetail["money"]> {
  const answer = await callEdge("consumer-vouchers-list", { place_id: placeId }, z.object({ money: z.unknown() }), { signal });
  return placeMoneyFrom(answer.money);
}

/** A Mesita place's id (a Google-only card's is "g:…"). */
export function isMesitaPlaceId(id: string): boolean {
  return MESITA_PLACE_ID.test(id);
}

export type PlaceActivity = {
  name: string;
  kind: "saved" | "viewed";
  at: string;
  /** The face the web's Social list draws (MESITA-6346): the photo, else
   *  the age on the sex's colour, else a grey disc. */
  avatarUrl: string | null;
  age: number | null;
  sex: "female" | "male" | "other" | null;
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
    person: z
      .object({
        name: z.string().nullish().catch(null),
        avatarUrl: z.string().nullish().catch(null),
        age: z.number().nullish().catch(null),
        sex: z.enum(["female", "male", "other"]).nullish().catch(null),
      })
      .nullish()
      .catch(null),
  })
  .transform((row): PlaceActivity => ({
    name: row.person?.name?.trim() || "Guest",
    kind: row.kind,
    at: row.at,
    avatarUrl: row.person?.avatarUrl || null,
    age: row.person?.age ?? null,
    sex: row.person?.sex ?? null,
  }));

/** A guest says the place closed (MESITA-7097). Staff check it; nothing
 *  changes on its own. A second report is the first. */
export async function reportPlaceClosed(placeId: string): Promise<void> {
  await callEdge("consumer-place-report", { place_id: placeId }, z.object({}), { mutation: true });
}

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
