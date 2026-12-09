// HOME › SOCIAL ON THE WEB (MESITA-6440), imported from the old guest web's
// lib/api/activity.ts (f89818baa^) and cut to the one read a visitor makes:
// consumer-activity-list, open in the anonymous gate. A visitor on mesita.ai
// never signs in, so the server answers as it answers anyone without an
// account: every person is "Guest" with their age and sex, no photo, no
// handle, and every time is cut to its day. The web shows that and nothing
// more. No track, no saved list, no person card, no block or report: those
// are the phone's. An anonymous caller is never `blocked`.

import type { SupabaseClient } from "@supabase/supabase-js";

import { invokeEF } from "./_invoke";

export type ActivityKind = "saved" | "viewed";

/** A person as the server sends them to an anonymous caller. The web reads
 *  only `name`, `sex` and `age`; it never draws `avatarUrl` or `handle`, even
 *  if either ever arrives (MESITA-6440: no photo of a person on the web). */
export type ActivityPerson = {
  name: string;
  /** Adults only; null is undisclosed. */
  sex?: "female" | "male" | "other" | null;
  /** Drawn in the face; null without a birth year. */
  age?: number | null;
  avatarUrl?: string | null;
  handle?: string | null;
  anonymous?: boolean;
};

/** The few fields of the event's place a row reads. The server sends the
 *  whole place card; the web draws its name and first photo. */
export type ActivityPlace = {
  id: string;
  slug?: string | null;
  name: string;
  photos?: string[] | null;
  /** A Google-only place shows no photo (the phone's api.ts). */
  googleOnly?: boolean | null;
  from_google?: boolean | null;
};

/** One event: one person, one place, one verb, never collapsed. */
export type ActivityFeedItem = {
  placeId: string;
  kind: ActivityKind;
  at: string;
  person: ActivityPerson;
  /** Km from the visitor's point to the PLACE, never the event's. Null
   *  without a point. */
  distanceKm: number | null;
  place: ActivityPlace;
};

/** One page. `next` says another page follows, null at the end. Signed out,
 *  the server pages by `shown` alone (MESITA-5994): `next` is only a flag. */
export type ActivityFeedPage = {
  items: ActivityFeedItem[];
  next: string | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Activity is recorded on Mesita places only; a Google-only card (`g:…`)
 *  has none. */
export function isMesitaPlaceId(id: string): boolean {
  return UUID_RE.test(id);
}

/** One page of Home › Social, or of one place's Social tab. */
export async function apiListActivityFeed(
  client: SupabaseClient,
  /** The visitor's point (Home's location); null sends none. */
  from: { lat: number; lng: number } | null,
  before?: string,
  /** One place's events alone, no circle (the place's Social tab). */
  placeId?: string,
  /** How many events are already held: an anonymous caller is paged by it,
   *  and Home's feed stops at the server's cap. */
  shown?: number,
): Promise<ActivityFeedPage> {
  const { items, next } = await invokeEF<{ items?: ActivityFeedItem[]; next?: string | null }>(
    client,
    "consumer-activity-list",
    {
      ...(from ? { lat: from.lat, lng: from.lng } : {}),
      ...(before ? { before } : {}),
      ...(placeId ? { place_id: placeId } : {}),
      ...(typeof shown === "number" && shown > 0 ? { shown } : {}),
    },
  );
  return { items: Array.isArray(items) ? items : [], next: next ?? null };
}
