// The two events a guest leaves on a place, and the name a PLACE'S TEAM is
// shown for one (MESITA-2442).
//
// Activity, not reviews (Pato, 2026-10-19): saved · viewed, one row per
// consumer × place × kind in public.place_activity. There is no `went` for now
// (Pato, MESITA-2567: "there is no visited. there is only viewed and liked"):
// it is refused on write; the table's CHECK still allows it, so it can come
// back without a migration.
//
// No guest or visitor is shown anybody here (Pato, 2027-01-02, MESITA-8234:
// Social left Mesita for the MVP; docs/future/social.md). The one reader of a
// person is Mesita Business's Views page (place-views-log.ts), whose SQL
// decides who is named by consumer_social_level's rule.

import { isUuid } from "../places/place-id.ts";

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

/** The name of a member who never gave a first name: the Me header's own
 *  fallback (MESITA-2612; "A member" is retired). */
export const MEMBER_FALLBACK_NAME = "Mesita member";

/** A Public member as a place's team sees them: the first name. Without one,
 *  "Guest" for a member who gave a birth year (MESITA-4857). */
export function memberName(row: { first_name: string | null; birth_year?: number | null }): string {
  return row.first_name?.trim() || (row.birth_year != null ? "Guest" : MEMBER_FALLBACK_NAME);
}

/** What a Private member is called where their name may not show: the place's
 *  Views page (_shared/business/place-views-log.ts). */
export const PRIVATE_NAME = "A private user";
