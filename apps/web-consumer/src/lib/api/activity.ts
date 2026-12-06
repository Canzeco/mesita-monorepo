// Social v1 (MESITA-2442): the two events (saved · viewed; no went since
// MESITA-2567) and the four ways they are read back. One helper per call, each one Edge Function.

import type { SupabaseClient } from "@supabase/supabase-js";
import { anonymousSessionId, currentViewer } from "@/lib/anonymous";
import { invokeEF } from "./_invoke";
import type { Place } from "./places";

export type ActivityKind = "saved" | "viewed";

/** A member as Social shows them (MESITA-4850): first name, photo and @handle
 *  when they share their Instagram; else their first name ("Sofia") with
 *  their age and sex in the face, no photo, no handle (`anonymous`). */
export type ActivityPerson = {
  name: string;
  /** Adults only; null is undisclosed. Optional (older EF payloads). */
  sex?: "female" | "male" | "other" | null;
  /** A Public member's age, drawn in their face (MESITA-4854). Optional
   *  (older EF payloads). */
  age?: number | null;
  avatarUrl: string | null;
  /** The verified Instagram username, without "@" (MESITA-2590), or
   *  "per***" when handleLocked. */
  handle: string | null;
  /** You see others' Instagram only if you show yours (MESITA-2594): the
   *  server masked this handle because your own Instagram is not connected
   *  or your profile is private. Never link it. */
  handleLocked: boolean;
  followers: number;
  isYou: boolean;
  /** The Plan (MESITA-2553). */
  plan: "free" | "premium";
  /** A verified Instagram (MESITA-2608): the Instagram mark on the face,
   *  on anonymous rows too. */
  instagram: boolean;
  /** MESITA-5296: the handle's one mark, Verified (a DM proved the account)
   *  or Not verified. Optional (older EF payloads read as Not verified). */
  instagramVerified?: boolean;
  /** No handle on this row: a member without Instagram (MESITA-2580), a
   *  view in the feed (MESITA-2594) or a hidden handle. Age and sex
   *  in words stand in for the name, and there is no photo (MESITA-4850). */
  anonymous: boolean;
};

/** One feed item: one member, one place, one verb — never collapsed
 *  (MESITA-2532). */
export type ActivityFeedItem = {
  placeId: string;
  kind: ActivityKind;
  at: string;
  person: ActivityPerson;
  /** Km from the guest's point to the PLACE, the only distance a row shows
   *  (MESITA-2946). Null without a guest point. */
  distanceKm: number | null;
  place: Place;
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Activity is recorded on Mesita places only; a Google-only card (`g:…`)
 *  is not a row yet. */
export function isMesitaPlaceId(id: string): boolean {
  return UUID_RE.test(id);
}

export async function apiTrackActivity(
  client: SupabaseClient,
  input: {
    kind: ActivityKind;
    placeId: string;
    on?: boolean;
    quiet?: boolean;
    /** Where the device is now (MESITA-2853): the feed says how far away
     *  the event happened. Omitted without a fix. */
    at?: { lat: number; lng: number } | null;
  },
): Promise<{ enriching: boolean }> {
  if (!isMesitaPlaceId(input.placeId)) return { enriching: false };
  // A `viewed` says whether the place is mid-Enrich after it (MESITA-2952).
  const res = await invokeEF<{
    kind: ActivityKind;
    on: boolean;
    enriching?: boolean;
  }>(client, "consumer-activity-track", {
    kind: input.kind,
    place_id: input.placeId,
    on: input.on ?? true,
    // A backfilled pre-Social save stays out of the feed (MESITA-2460).
    ...(input.quiet ? { quiet: true } : {}),
    ...(input.at ? { lat: input.at.lat, lng: input.at.lng } : {}),
    // A signed-out view carries the visitor's session id (MESITA-5524).
    ...(input.kind === "viewed" && currentViewer() === "anonymous"
      ? { anonymous_id: anonymousSessionId() }
      : {}),
  });
  return { enriching: res.enriching === true };
}

/** One page of the feed (MESITA-3220). `next` is where the following page
 *  starts, null at the end; a page can be short, or empty, and still have one. */
export type ActivityFeedPage = {
  items: ActivityFeedItem[];
  next: string | null;
  /** The viewer is private, so they see nobody (MESITA-4854). */
  blocked?: SocialBlocked;
};
export type SocialBlocked = "private" | "minor" | "no_birth_year";

/** What a private member reads where activity would be. */
export const SOCIAL_BLOCKED: Record<
  SocialBlocked,
  { title: string; description: string; fix: string | null }
> = {
  private: {
    title: "Your profile is private",
    description: "Make it public to see what other guests view and like.",
    fix: "Change privacy",
  },
  minor: {
    title: "Social is for guests over 18",
    description: "Your profile is always private.",
    fix: null,
  },
  no_birth_year: {
    title: "Add your year of birth",
    description: "Then you can see what other guests view and like.",
    fix: "Open Profile",
  },
};

export async function apiListActivityFeed(
  client: SupabaseClient,
  from: { lat: number; lng: number } | null,
  before?: string,
  /** One place's events alone, no circle (the Social tab, MESITA-3417). */
  placeId?: string,
  /** How many events Home already holds: the server stops at Admin's
   *  latest-events number (MESITA-4572). */
  shown?: number,
): Promise<ActivityFeedPage> {
  const { items, next, blocked } = await invokeEF<ActivityFeedPage>(
    client,
    "consumer-activity-list",
    {
      ...(from ? { lat: from.lat, lng: from.lng } : {}),
      ...(before ? { before } : {}),
      ...(placeId ? { place_id: placeId } : {}),
      ...(typeof shown === "number" && shown > 0 ? { shown } : {}),
    },
  );
  return { items, next, ...(blocked ? { blocked } : {}) };
}

export async function apiSavedActivity(
  client: SupabaseClient,
): Promise<{ ids: string[]; places: Place[]; truncated: boolean }> {
  const { ids, places, truncated } = await invokeEF<{
    ids: string[];
    places: Place[];
    truncated?: boolean;
  }>(client, "consumer-saved-places-list", {});
  return { ids, places, truncated: truncated === true };
}

/** One event in a member's history: what they did, where, when. */
export type MemberHistoryItem = {
  placeId: string;
  kind: ActivityKind;
  at: string;
  /** Only the first page's places carry a card (MESITA-3212); the rest come
   *  from apiMemberHistoryCards. */
  place?: Place;
};

/** The member behind one feed event and their whole history, liked and
 *  viewed, newest first: Social's person card (MESITA-2609, replacing
 *  MESITA-2583's liked-only list). The event names the member, never an id
 *  (MESITA-2460). The person is named by a like's rule, so the card may name
 *  a handle the row did not; a deleted member returns null. `first` is how
 *  many places of each verb come with their card. */
export async function apiMemberHistory(
  client: SupabaseClient,
  event: Pick<ActivityFeedItem, "placeId" | "kind" | "at">,
  first: number,
): Promise<{ person: ActivityPerson | null; items: MemberHistoryItem[] }> {
  const { person, items } = await invokeEF<{
    person: ActivityPerson | null;
    items: MemberHistoryItem[];
  }>(client, "consumer-person-get", {
    place_id: event.placeId,
    kind: event.kind,
    at: event.at,
    first,
  });
  return { person, items };
}

/** The person card's next page of place cards. A place missing from the
 *  answer is no longer listed. */
export async function apiMemberHistoryCards(
  client: SupabaseClient,
  placeIds: string[],
): Promise<Place[]> {
  const { places } = await invokeEF<{ places: Place[] }>(
    client,
    "consumer-person-get",
    { fill: placeIds },
  );
  return places;
}

/** Why a guest reports a member: consumer-person-report's REASONS. "other"
 *  needs a note. */
export const PERSON_REPORT_REASONS = [
  "harassment",
  "spam",
  "inappropriate",
  "other",
] as const;
export type PersonReportReason = (typeof PERSON_REPORT_REASONS)[number];

/** The guest stops seeing the member behind one Social event. */
export async function apiBlockPerson(
  client: SupabaseClient,
  event: Pick<ActivityFeedItem, "placeId" | "kind" | "at">,
): Promise<void> {
  await invokeEF<Record<string, never>>(client, "consumer-person-block", {
    place_id: event.placeId,
    kind: event.kind,
    at: event.at,
  });
}

/** The guest reports the member behind one Social event. */
export async function apiReportPerson(
  client: SupabaseClient,
  event: Pick<ActivityFeedItem, "placeId" | "kind" | "at">,
  reason: PersonReportReason,
  note: string,
): Promise<void> {
  const trimmed = note.trim();
  await invokeEF<Record<string, never>>(client, "consumer-person-report", {
    place_id: event.placeId,
    kind: event.kind,
    at: event.at,
    reason,
    ...(trimmed ? { note: trimmed } : {}),
  });
}
