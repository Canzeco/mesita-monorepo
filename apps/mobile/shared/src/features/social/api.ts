import { z } from "zod";

import { placeSchema, type CatalogPlace } from "@/features/discovery";
import { type ActivityCursor, FIRST_ACTIVITY_PAGE, nextCursor, pagingBody } from "@/lib/activity-paging";
import { callEdge } from "@/lib/edge";
import i18n from "@/lib/i18n/config";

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
      name: row.person?.name ?? i18n.t("social.label.guest"),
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

/** Place cards fetched at a time (MESITA-5389, matching the deleted web guest
 *  app's HISTORY_BATCH in SocialFeed.tsx): `getPerson` asks the server for
 *  this many places of each verb up front; `getPersonCards` asks for this
 *  many more by id once the guest taps "Show more". */
export const HISTORY_BATCH = 12;

/** One event in the person's history. `place` is null when the server has not
 *  sent that place's card yet (MESITA-3212's paging, consumer-person-get's
 *  `first`): the screen asks for it with `getPersonCards`. */
export type HistoryEvent = { placeId: string; kind: string; at: string; place: CatalogPlace | null };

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

/** The same card Home and Me › Liked draw (readCards on the server). */
const placeCard = placeSchema.nullish().catch(null);

/** The member behind one feed event and the first page of their history
 *  (MESITA-2609): every event comes back, newest first, but only the first
 *  `first` places of each verb carry a card — the rest have `place: null`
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
          name: answer.person.name ?? i18n.t("social.label.guest"),
          avatarUrl: answer.person.avatarUrl ?? null,
          age: answer.person.age ?? null,
          sex: answer.person.sex ?? null,
          handle: answer.person.handle ?? null,
          verified: answer.person.instagramVerified === true,
          history: answer.items.map((item) => ({
            placeId: item.placeId,
            kind: item.kind ?? "",
            at: item.at ?? "",
            place: item.place ?? null,
          })),
        }
      : null,
  );
}

/** The history's next page: place cards by id (MESITA-3212's "fill"). A
 *  place missing from the answer is no longer listed, so the screen drops
 *  it rather than asking again. */
export function getPersonCards(placeIds: string[], signal?: AbortSignal): Promise<Map<string, CatalogPlace>> {
  if (placeIds.length === 0) return Promise.resolve(new Map());
  return callEdge("consumer-person-get", { fill: placeIds }, z.object({ places: z.array(placeCard).catch([]) }), { signal }).then(
    (answer) => new Map(answer.places.flatMap((place) => (place ? [[place.id, place] as const] : []))),
  );
}

export const REPORT_REASONS = [
  { key: "harassment", get label() { return i18n.t("social.label.harassment"); } },
  { key: "spam", get label() { return i18n.t("social.label.spam"); } },
  { key: "inappropriate", get label() { return i18n.t("social.label.inappropriate"); } },
  { key: "other", get label() { return i18n.t("social.label.somethingElse"); } },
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
