// Privacy levels (MESITA-4850): what a PLACE'S TEAM sees of a member who
// opened or liked it (Mesita Business, Views; MESITA-8185). No guest sees
// another (Pato, 2027-01-02, MESITA-8234), so the choice changes nothing in
// the guest's own apps.
// Private: "A private user", from the next day.
// Public: first name and photo; one Public choice (MESITA-6264), no opt-in.
//
// MINORS ARE ALWAYS PRIVATE (Pato, 2026-11-24: "minors have their accounts in
// private automatically and cannot change that configuration. only ask for
// the year").
// A year alone proves 18 only once this year − birth year is 19,
// so that is the line; no birth year is no proof. The same rule as SQL's
// consumer_social_level, which decides who the Views page names.

const SOCIAL_LEVELS = ["private", "public", "instagram"] as const;
type SocialLevel = typeof SOCIAL_LEVELS[number];
type SocialLock = "minor" | "no_birth_year" | null;

const ADULT_YEARS = 19;

export function isSocialLevel(v: unknown): v is SocialLevel {
  return typeof v === "string" && (SOCIAL_LEVELS as readonly string[]).includes(v);
}

/** Why the guest cannot leave Private, or null. */
export function socialLock(birthYear: number | null | undefined, now: Date = new Date()): SocialLock {
  if (birthYear == null) return "no_birth_year";
  return now.getUTCFullYear() - birthYear < ADULT_YEARS ? "minor" : null;
}

export type SocialFacts = {
  birth_year: number | null;
  social_private: boolean | null;
  instagram_verified_at: string | null;
  instagram_handle_shown: boolean | null;
};

export function socialLevel(c: SocialFacts, now: Date = new Date()): SocialLevel {
  if (c.social_private === true || socialLock(c.birth_year, now)) return "private";
  return c.instagram_verified_at != null && c.instagram_handle_shown === true ? "instagram" : "public";
}

/** The column a chosen level writes. TWO CHOICES (Pato, 2026-12-06,
 *  MESITA-6264: "its either private or public … if its in public, everyone
 *  can see your instagram"): Private or Public; a stored "instagram" is
 *  read as Public. The handle's own flag is the server's (on by
 *  default, off for a handle another guest proved), never the guest's. */
export function levelPatch(level: SocialLevel): { social_private: boolean } {
  return { social_private: level === "private" };
}

/** The age someone else may see, by the year alone. Null for anyone who is
 *  not surely an adult. A number, never words (Pato, 2026-11-24, MESITA-4854:
 *  "don't say early twenties"). */
export function shownAge(birthYear: number | null | undefined, now: Date = new Date()): number | null {
  if (birthYear == null || socialLock(birthYear, now)) return null;
  return now.getUTCFullYear() - birthYear;
}

/** A member with no name to show. The words never say age or sex: the face
 *  does (Pato, 2026-11-24, MESITA-4857: "redundant, the image already displays"). */
export const GUEST_NAME = "Guest";

export type ShownSex = "female" | "male" | "other";

/** Sex as the face's colour shows it; never for anyone who is not surely an adult. */
export function shownSex(birthYear: number | null | undefined, sex: string | null | undefined, now: Date = new Date()): ShownSex | null {
  if (shownAge(birthYear, now) === null) return null;
  return sex === "female" || sex === "male" || sex === "other" ? sex : null;
}
