// The two events a guest leaves on a place, and the person a PLACE'S TEAM is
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
  /** The age in a no-photo face: a Public member's (MESITA-4854), and a
   *  member sharing Instagram with no photo (MESITA-5426: else the face is
   *  an empty disc); null under a photo, and for anyone not surely an adult. */
  age: number | null;
  avatarUrl: string | null;
  /** The verified Instagram username, without "@" (MESITA-2590 shows it in
   *  full). Null without a named Instagram: an anonymous member never
   *  carries one. */
  handle: string | null;
  /** Always false: no handle is masked since MESITA-4858 ended MESITA-2594's
   *  give to get. Kept because the phone app's schema reads it. */
  handleLocked: boolean;
  followers: number;
  isYou: boolean;
  /** Plan: free or premium, the subscription (MESITA-2553). */
  plan: ConsumerPlan;
  /** A verified Instagram (MESITA-2608): the Instagram mark on the face.
   *  Carried on anonymous rows too; the handle itself is not. */
  instagram: boolean;
  /** MESITA-5296: the handle's one mark, Verified (a DM proved the account,
   *  `instagram_proved_at`) or Not verified; nothing in between. Only where
   *  a handle shows: false on an anonymous row. */
  instagramVerified: boolean;
  /** No handle on this row: a member without a verified Instagram
   *  (MESITA-2580) or any view in the feed (MESITA-2594).
   *  The FIRST NAME still shows (MESITA-2612: never "A member"), and so do
   *  Plan, the Instagram flag and the photo (MESITA-2608; every
   *  profile is public, MESITA-4690). Every row is a door to the person card
   *  (MESITA-2609). */
  anonymous: boolean;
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

/** "@Perdon " → "perdon", or null. */
export function cleanHandle(handle: string | null | undefined): string | null {
  const h = handle?.trim().replace(/^@/, "").toLowerCase();
  return h || null;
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
  avatar_url: string | null;
  instagram_handle: string | null;
  instagram_followers_count: number | null;
  plan?: string | null;
  anonymous?: boolean | null;
  /** The feed's rows only (MESITA-2608): a verified Instagram. */
  instagram?: boolean | null;
  /** MESITA-5296: set by withInstagramProof before the rows are shaped. */
  instagram_verified?: boolean;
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
  // A Public member is their first name ("Sofia"; age and sex are the face,
  // MESITA-4857),
  // a named one their first name; with no name, age and sex in words. A
  // Public row is the one SQL marks anonymous with a birth year.
  // A named member's photo is their face; with no photo, the age/sex face
  // like everyone's (MESITA-5332, MESITA-5426), never an empty disc.
  const age = row.anonymous === true || !row.avatar_url ? shownAge(row.birth_year) : null;
  const given = row.first_name?.trim();
  const first = given ||
    (row.birth_year != null ? GUEST_NAME : MEMBER_FALLBACK_NAME);
  const sex = shownSex(row.birth_year, row.sex);
  if (row.anonymous === true) {
    // No handle, no followers; the face and the name show (MESITA-2608,
    // MESITA-2612); every profile is public (MESITA-4690).
    return {
      name: first,
      sex,
      age,
      avatarUrl: row.avatar_url ?? null,
      handle: null,
      handleLocked: false,
      followers: 0,
      isYou,
      plan: toPlan(row.plan),
      instagram: row.instagram === true,
      instagramVerified: false,
      anonymous: true,
    };
  }
  const handle = cleanHandle(row.instagram_handle);
  return {
    // The name is the first name; the feed leads with it, never the handle (MESITA-3070).
    name: first,
    sex,
    age,
    avatarUrl: row.avatar_url ?? null,
    handle,
    handleLocked: false,
    // Your own count only (MESITA-4246, q2a): never shown to anyone else.
    followers: isYou
      ? Math.max(0, Math.trunc(Number(row.instagram_followers_count ?? 0)) || 0)
      : 0,
    isYou,
    plan: toPlan(row.plan),
    // A named row without the flag reads it off the handle: Instagram when
    // one shows.
    instagram: row.instagram ?? handle != null,
    instagramVerified: handle != null && row.instagram_verified === true,
    anonymous: false,
  };
}

/** What a Private member is called where their name may not show: the place's
 *  Views page (_shared/business/place-views-log.ts). */
export const PRIVATE_NAME = "A private user";
