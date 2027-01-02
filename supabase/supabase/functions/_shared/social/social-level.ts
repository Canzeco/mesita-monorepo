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

const SOCIAL_LEVELS = ["private", "public"] as const;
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
};

export function socialLevel(c: SocialFacts, now: Date = new Date()): SocialLevel {
  if (c.social_private === true || socialLock(c.birth_year, now)) return "private";
  return "public";
}

/** The column a chosen level writes. Two choices (Pato, 2026-12-06,
 *  MESITA-6264: "its either private or public"). */
export function levelPatch(level: SocialLevel): { social_private: boolean } {
  return { social_private: level === "private" };
}
