// Social v1 (MESITA-2442): the two events and how they are read back.
//
// Activity, not reviews (Pato, 2026-10-19): saved · viewed, one row per
// consumer × place × kind in public.place_activity. There is no `went` for now
// (Pato, MESITA-2567: "there is no visited. there is only viewed and liked"):
// it is refused on write and dropped on read; the table's CHECK still allows
// it, so it can come back without a migration. Who may appear is decided in
// SQL (the readers) by consumer_social_level's rule: of a private member only
// a like comes back, with no identity (MESITA-8173, privateEvent below).
// This module only
// shapes what those readers return. No photo and no Instagram of anyone
// (MESITA-8233), even while the readers' rows still carry those columns:
// the feed's events (one row each, newest first, near the guest) and the
// place profile's line.

import { isUuid } from "../places/place-id.ts";
import { GUEST_NAME, shownAge, type ShownSex, shownSex } from "./social-level.ts";

const ACTIVITY_KINDS = ["saved", "viewed"] as const;
export type ActivityKind = typeof ACTIVITY_KINDS[number];

export function isActivityKind(v: unknown): v is ActivityKind {
  return typeof v === "string" &&
    (ACTIVITY_KINDS as readonly string[]).includes(v);
}

/** Only Mesita places carry activity. A Google-only card (`g:<id>`) is not a
 *  row yet, so its save stays in the browser until the place is created. */
export function isMesitaPlaceId(v: unknown): v is string {
  return isUuid(v);
}

/** One person as the feed and the line show them. */
export type ActivityPerson = {
  name: string;
  /** Adults only (MESITA-4850); null is undisclosed. */
  sex: ShownSex | null;
  /** The face is the age and sex; null for anyone not surely an adult. */
  age: number | null;
  /** Always null: Social shows nobody's photo. */
  avatarUrl: null;
  isYou: boolean;
  /** Plan: free or premium, the subscription (MESITA-2553). */
  plan: ConsumerPlan;
  /** MESITA-8173: a Private member's like. Only on such a row: the apps say
   *  "A private user" in the guest's language and open no person card. */
  private?: true;
};

/** The plan (MESITA-2553). Class (regular/VIP) is deleted (MESITA-5455). */
type ConsumerPlan = "free" | "premium";

const unknownSeen = new Set<string>();

/** Logs a value the CHECK should have made impossible, once per value. */
function noteUnknown(field: string, v: unknown): void {
  if (v == null) return;
  const key = `${field}:${String(v)}`;
  if (unknownSeen.has(key)) return;
  unknownSeen.add(key);
  console.warn(`unknown_${field}_value`, JSON.stringify({ value: String(v) }));
}

/** Anything but "premium" reads as free: an old row or a missing field must never
 *  show a plan the member does not have. */
function toPlan(v: unknown): ConsumerPlan {
  if (v === "premium") return "premium";
  if (v !== "free") noteUnknown("plan", v);
  return "free";
}

/** The name of a member who never gave a first name: the Me header's own
 *  fallback (MESITA-2612; "A member" is retired). */
export const MEMBER_FALLBACK_NAME = "Mesita member";

/** A row from social_feed_page, social_place_page or place_activity_history_by. */
export type ActivityRow = {
  consumer_id: string;
  place_id?: string;
  kind: string;
  created_at: string;
  first_name: string | null;
  plan?: string | null;
  /** The feed and the person card (MESITA-4850), for the age and sex of the face: the
   *  year never leaves the server. Absent elsewhere. */
  birth_year?: number | null;
  sex?: string | null;
  total?: number | string | null;
};

export function toPerson(
  row: ActivityRow,
  viewerId: string,
): ActivityPerson {
  const isYou = row.consumer_id === viewerId;
  // A Public member is their first name; age and sex are the face (MESITA-4857).
  const given = row.first_name?.trim();
  const first = given ||
    (row.birth_year != null ? GUEST_NAME : MEMBER_FALLBACK_NAME);
  return {
    name: first,
    sex: shownSex(row.birth_year, row.sex),
    age: shownAge(row.birth_year),
    avatarUrl: null,
    isYou,
    plan: toPlan(row.plan),
  };
}

/** One feed item: one member, one place, one verb (Pato, MESITA-2532:
 *  "don't mention and Xothers, is juse one person one place events"). No
 *  collapsing; the client never says "and N others". */
export type FeedEvent = {
  placeId: string;
  kind: ActivityKind;
  at: string;
  person: ActivityPerson;
  // No point and no event distance (MESITA-2946, Pato: "someone can move
  // between two notifications and use some trigonometry … to find
  // someone"): two viewer spots and two km locate the member. The row shows
  // the place's distance only.
};

/** Every row is its own event, newest first ("list all the fucking events"),
 *  by time only. A row with no place or an unknown verb is dropped. */
export function feedEvents(
  rows: readonly ActivityRow[],
  viewerId: string,
): FeedEvent[] {
  return [...rows]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .flatMap((row) =>
      row.place_id && isActivityKind(row.kind)
        ? [{
          placeId: row.place_id,
          kind: row.kind,
          at: row.created_at,
          person: toPerson(row, viewerId),
        }]
        : []
    );
}

/** Someone as an ANONYMOUS visitor sees them (MESITA-4246): age and sex in
 *  words, never a name (MESITA-4850). No photo, no plan; never "you". */
export function anonymousPerson(row: ActivityRow): ActivityPerson {
  return {
    name: GUEST_NAME,
    sex: shownSex(row.birth_year, row.sex),
    age: shownAge(row.birth_year),
    avatarUrl: null,
    isYou: false,
    plan: "free",
  };
}

/** What a phone build from before MESITA-8173 shows for a private like; a newer
 *  app reads `private` and says it in the guest's language. */
export const PRIVATE_NAME = "A private user";

/** A PRIVATE MEMBER'S LIKE (Pato, 2026-12-30, MESITA-8173): that somebody liked
 *  this place that day, to every caller. Built from the place and the day
 *  alone, never from the row's other fields, so two likes of one member share
 *  nothing. Private members' views never come back; one that did is dropped. */
export function privateEvent(row: { place_id?: string; kind: string; created_at: string }): FeedEvent | undefined {
  if (!row.place_id || row.kind !== "saved") return undefined;
  return {
    placeId: row.place_id,
    kind: "saved",
    at: coarseAt(row.created_at),
    person: {
      name: PRIVATE_NAME,
      sex: null,
      age: null,
      avatarUrl: null,
      isYou: false,
      plan: "free",
      private: true,
    },
  };
}

/** An event's time as an anonymous visitor sees it, and a private like's as
 *  everyone does: the start of its UTC day, so a feed read cannot time a
 *  member's visit to the minute. */
export function coarseAt(at: string): string {
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) return at;
  const d = new Date(ms);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
}

/** The feed as an anonymous visitor sees it (pure). */
export function anonymousFeedEvents(rows: readonly ActivityRow[]): FeedEvent[] {
  return [...rows]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .flatMap((row) =>
      row.place_id && isActivityKind(row.kind)
        ? [{ placeId: row.place_id, kind: row.kind, at: coarseAt(row.created_at), person: anonymousPerson(row) }]
        : []
    );
}
