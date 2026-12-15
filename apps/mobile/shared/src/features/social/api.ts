import { z } from "zod";

import { type ActivityCursor, FIRST_ACTIVITY_PAGE, nextCursor, pagingBody } from "@/lib/activity-paging";
import { callEdge } from "@/lib/edge";

const text = z.string().nullish().catch(null);

export type FeedItem = {
  placeId: string;
  kind: "saved" | "viewed";
  at: string;
  name: string;
  avatarUrl: string | null;
  age: number | null;
  sex: "female" | "male" | "other" | null;
  /** Public + Instagram only (MESITA-5222); masked handles are dropped. */
  handle: string | null;
  /** MESITA-5296: the handle's mark, Verified or Not verified. */
  verified: boolean;
  placeName: string;
  photo: string | null;
  distanceKm: number | null;
};

const sex = z.enum(["female", "male", "other"]).nullish().catch(null);

const itemSchema = z
  .object({
    placeId: z.string(),
    kind: z.enum(["saved", "viewed"]).catch("viewed"),
    at: z.string(),
    distanceKm: z.number().nullish().catch(null),
    person: z
      .object({
        name: text,
        avatarUrl: text,
        handle: text,
        handleLocked: z.boolean().nullish().catch(null),
        age: z.number().nullish().catch(null),
        sex,
        instagramVerified: z.boolean().nullish().catch(null),
      })
      .nullish()
      .catch(null),
    place: z
      .object({
        name: text,
        photos: z.array(z.string()).catch([]),
        googleOnly: z.boolean().nullish().catch(null),
        from_google: z.boolean().nullish().catch(null),
      })
      .nullish()
      .catch(null),
  })
  .transform((row): FeedItem => {
    const google = row.place?.googleOnly === true || row.place?.from_google === true;
    return {
      placeId: row.placeId,
      kind: row.kind,
      at: row.at,
      name: row.person?.name ?? "Guest",
      avatarUrl: row.person?.avatarUrl ?? null,
      age: row.person?.age ?? null,
      sex: row.person?.sex ?? null,
      handle: row.person?.handle && !row.person.handleLocked ? row.person.handle : null,
      verified: row.person?.instagramVerified === true,
      placeName: row.place?.name ?? "A place",
      photo: google ? null : (row.place?.photos[0] ?? null),
      distanceKm: row.distanceKm ?? null,
    };
  });

/** `cursor` is the page after this one (MESITA-5994), or null at the end. */
export type FeedPage = { items: FeedItem[]; next: string | null; cursor: ActivityCursor | null; blocked: string | null };

/** `point` is Home's location; a picked city sends its centre and its
 *  circle's `radiusKm`, and the server keeps that circle, newest first
 *  (MESITA-6938). A point alone is ranked by recency × proximity. */
export function listFeed(
  point: { lat: number; lng: number; radiusKm?: number } | null,
  cursor: ActivityCursor = FIRST_ACTIVITY_PAGE,
  signal?: AbortSignal,
): Promise<FeedPage> {
  return callEdge(
    "consumer-activity-list",
    {
      ...(point ? { lat: point.lat, lng: point.lng } : {}),
      ...(point?.radiusKm ? { radiusKm: point.radiusKm } : {}),
      ...pagingBody(cursor),
    },
    z.object({
      items: z.array(itemSchema).catch([]),
      next: text,
      blocked: text,
    }),
    { signal },
  ).then((answer) => ({
    items: answer.items,
    next: answer.next ?? null,
    cursor: nextCursor(cursor, answer.next ?? null, answer.items.length),
    blocked: answer.blocked ?? null,
  }));
}

/** Place cards fetched at a time (MESITA-5389, matching web's HISTORY_BATCH
 *  in SocialFeed.tsx): `getPerson` asks the server for this many places of
 *  each verb up front; `getPersonCards` asks for this many more by id once
 *  the guest taps "Show more". */
export const HISTORY_BATCH = 12;

/** One event in the person's history. `placeName` is null when the server
 *  has not sent that place's card yet (MESITA-3212's paging, consumer-web-get-
 *  person's `first`): the screen asks for it with `getPersonCards`. */
export type HistoryEvent = { placeId: string; kind: string; at: string; placeName: string | null; photo: string | null };

export type Person = {
  name: string;
  avatarUrl: string | null;
  age: number | null;
  sex: "female" | "male" | "other" | null;
  handle: string | null;
  /** MESITA-5296: the handle's mark, Verified or Not verified. */
  verified: boolean;
  history: HistoryEvent[];
};

const placeCard = z
  .object({
    name: text,
    photos: z.array(z.string()).catch([]),
    googleOnly: z.boolean().nullish().catch(null),
    from_google: z.boolean().nullish().catch(null),
  })
  .nullish()
  .catch(null);

function cardFields(place: z.infer<typeof placeCard>): { placeName: string; photo: string | null } {
  const google = place?.googleOnly === true || place?.from_google === true;
  return { placeName: place?.name ?? "A place", photo: google ? null : (place?.photos[0] ?? null) };
}

/** The member behind one feed event and the first page of their history
 *  (MESITA-2609): every event comes back, newest first, but only the first
 *  `first` places of each verb carry a card — the rest have `placeName: null`
 *  until `getPersonCards` fills them in. */
export function getPerson(
  event: { placeId: string; kind: string; at: string },
  first: number = HISTORY_BATCH,
  signal?: AbortSignal,
): Promise<Person | null> {
  return callEdge(
    "consumer-person-get",
    { place_id: event.placeId, kind: event.kind, at: event.at, first },
    z.object({
      person: z
        .object({
          name: text,
          avatarUrl: text,
          age: z.number().nullish().catch(null),
          sex,
          handle: text,
          instagramVerified: z.boolean().nullish().catch(null),
        })
        .nullish()
        .catch(null),
      items: z
        .array(
          z.object({
            placeId: z.string(),
            kind: text,
            at: text,
            place: placeCard,
          }),
        )
        .catch([]),
    }),
    { signal },
  ).then((answer) =>
    answer.person
      ? {
          name: answer.person.name ?? "Guest",
          avatarUrl: answer.person.avatarUrl ?? null,
          age: answer.person.age ?? null,
          sex: answer.person.sex ?? null,
          handle: answer.person.handle ?? null,
          verified: answer.person.instagramVerified === true,
          history: answer.items.map((item) => ({
            placeId: item.placeId,
            kind: item.kind ?? "",
            at: item.at ?? "",
            ...(item.place === null ? { placeName: null, photo: null } : cardFields(item.place)),
          })),
        }
      : null,
  );
}

/** The history's next page: place cards by id (MESITA-3212's "fill"). A
 *  place missing from the answer is no longer listed, so the screen drops
 *  it rather than asking again. */
export function getPersonCards(placeIds: string[], signal?: AbortSignal): Promise<Map<string, { placeName: string; photo: string | null }>> {
  if (placeIds.length === 0) return Promise.resolve(new Map());
  return callEdge(
    "consumer-person-get",
    { fill: placeIds },
    z.object({
      places: z.array(z.object({ id: z.string(), name: text, photos: z.array(z.string()).catch([]), googleOnly: z.boolean().nullish().catch(null), from_google: z.boolean().nullish().catch(null) })).catch([]),
    }),
    { signal },
  ).then((answer) => new Map(answer.places.map((place) => [place.id, cardFields(place)])));
}

export const REPORT_REASONS = [
  { key: "harassment", label: "Harassment" },
  { key: "spam", label: "Spam" },
  { key: "inappropriate", label: "Inappropriate" },
  { key: "other", label: "Something else" },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]["key"];

export async function reportPerson(event: { placeId: string; kind: string; at: string }, reason: ReportReason, note: string): Promise<void> {
  const trimmed = note.trim();
  await callEdge(
    "consumer-person-report",
    { place_id: event.placeId, kind: event.kind, at: event.at, reason, ...(trimmed ? { note: trimmed } : {}) },
    z.object({}),
    { mutation: true },
  );
}

export async function blockPerson(event: { placeId: string; kind: string; at: string }): Promise<void> {
  await callEdge(
    "consumer-person-block",
    { place_id: event.placeId, kind: event.kind, at: event.at },
    z.object({}),
    { mutation: true },
  );
}
