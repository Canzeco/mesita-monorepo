// The two things a card needs: a first name, and the year of birth. The rule
// is the server's (this year minus that year is at least 14); the page only
// never offers what it would refuse.

export const MIN_AGE = 14;

/** The years on offer, newest first. */
export function birthYears(now: Date = new Date()): number[] {
  const newest = now.getUTCFullYear() - MIN_AGE;
  return Array.from({ length: 87 }, (_, i) => newest - i);
}

export function bornOk(year: unknown, now: Date = new Date()): year is number {
  return typeof year === "number" && Number.isInteger(year) && year >= 1900 && now.getUTCFullYear() - year >= MIN_AGE;
}

export function tidyName(v: unknown): string {
  return typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, 60) : "";
}

/** An Instagram username as typed, or a link to a profile. The rule is the
 *  server's (`normalizeHandle`); this only stops what it would surely refuse,
 *  before anything is saved. */
export function instagramOk(v: string): boolean {
  const typed = v.trim();
  return /instagram\.com\//i.test(typed) || /^@?[a-z0-9._]{1,30}$/i.test(typed);
}

/** The first name on the guest's Google account, to start the field with. */
export function googleFirstName(meta: unknown): string {
  const m = (meta ?? {}) as Record<string, unknown>;
  const given = tidyName(m.given_name);
  if (given) return given;
  const full = tidyName(m.full_name) || tidyName(m.name);
  const cut = full.lastIndexOf(" ");
  return cut === -1 ? full : full.slice(0, cut);
}

/** Came in by phone and never connected Google: the one guest who is offered it. */
export function phoneOnly(appMetadata: unknown): boolean {
  const providers = (appMetadata as { providers?: unknown } | null | undefined)?.providers;
  return Array.isArray(providers) && providers.includes("phone") && !providers.includes("google");
}
