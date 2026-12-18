import type { Profile } from "@/features/auth";
import i18n from "@/lib/i18n/config";

export const MIN_AGE = 14;

export const SEXES = [
  { value: "female", get label() { return i18n.t("me.label.female"); } },
  { value: "male", get label() { return i18n.t("me.label.male"); } },
  { value: "other", get label() { return i18n.t("me.label.other"); } },
] as const;
export type Sex = (typeof SEXES)[number]["value"];

/** What a save writes, from sign-up and from Me › Profile: the whole name
 *  (MESITA-7256) and the year of birth only (MESITA-6333), no day, no month. */
export type Details = { firstName: string; lastName: string; sex: Sex; birthYear: number };
export type Draft = { firstName: string; lastName: string; sex: string; birthYear: string };
export type DraftErrors = Partial<Record<keyof Draft, string>>;

export function draftOf(p: Profile | undefined): Draft {
  return {
    firstName: p?.firstName ?? "",
    lastName: p?.lastName ?? "",
    sex: p?.sex ?? "",
    birthYear: p?.birthYear ? String(p.birthYear) : "",
  };
}

const tidy = (name: string) => name.trim().replace(/\s+/g, " ");

export function checkDraft(
  draft: Draft,
  now: Date = new Date(),
): { details: Details; errors: null } | { details: null; errors: DraftErrors } {
  const errors: DraftErrors = {};
  const firstName = tidy(draft.firstName);
  const lastName = tidy(draft.lastName);
  const sex = SEXES.find((s) => s.value === draft.sex)?.value;
  const year = /^\d{4}$/.test(draft.birthYear.trim()) ? Number(draft.birthYear) : null;
  // In the guest's language (MESITA-5833): checkDraft runs at render.
  if (!firstName) errors.firstName = i18n.t("me.profile.enterFirst");
  if (!lastName) errors.lastName = i18n.t("me.profile.enterLast");
  if (!sex) errors.sex = i18n.t("me.profile.chooseOne");
  if (year === null || year < 1900 || year > now.getFullYear()) errors.birthYear = i18n.t("me.profile.enterYear");
  else if (now.getFullYear() - year < MIN_AGE) errors.birthYear = i18n.t("me.profile.tooYoung", { age: MIN_AGE });
  if (Object.keys(errors).length > 0 || !sex || year === null) return { details: null, errors };
  return { details: { firstName, lastName, sex, birthYear: year }, errors: null };
}

/** A re-read shows the save happened. */
export function wasSaved(profile: Profile, d: Details): boolean {
  return (
    profile.firstName === d.firstName &&
    profile.lastName === d.lastName &&
    profile.sex === d.sex &&
    profile.birthYear === d.birthYear
  );
}

// ─── Sign-up (MESITA-6256, MESITA-6333): name · sex · year of birth ──
// The year alone (Pato 2026-12-07: "not exact birthday, just year of birth /
// don't ask month nor day"; MESITA-6277's full date is gone), picked from
// birthYears(), so the floor is the server's: current year − year >= MIN_AGE.
// First and last name (Pato, 2026-12-17, MESITA-7256), so Reserve asks neither.

export type SignUpDraft = { firstName: string; lastName: string; sex: string; birthYear: string };
export type SignUpErrors = Partial<Record<keyof SignUpDraft, string>>;

/** A stored profile as the answers each step starts with. */
export function signUpDraftOf(p: Profile | undefined, google: GoogleName = { first: "", last: "" }): SignUpDraft {
  return { firstName: p?.firstName || google.first, lastName: p?.lastName || google.last, sex: p?.sex ?? "", birthYear: p?.birthYear ? String(p.birthYear) : "" };
}

export type GoogleName = { first: string; last: string };

/** The Google account's name: given_name and family_name when Google sends
 *  them, else the full name split before its last word. Apple and the phone
 *  send none. Pure. */
export function googleNameOf(meta: Record<string, unknown> | null | undefined): GoogleName {
  const text = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
  const given = text(meta?.given_name);
  if (given) return { first: given, last: text(meta?.family_name) };
  const full = text(meta?.full_name) || text(meta?.name);
  const cut = full.lastIndexOf(" ");
  return cut === -1 ? { first: full, last: "" } : { first: full.slice(0, cut), last: full.slice(cut + 1) };
}

/** The year of birth as saved, or the error in the guest's language. */
function checkBirthYear(typed: string, now: Date = new Date()): { year: number } | { error: string } {
  const value = typed.trim();
  if (!value) return { error: i18n.t("me.onboarding.yearEmpty") };
  const year = /^\d{4}$/.test(value) ? Number(value) : null;
  if (year === null || year < 1900 || year > now.getFullYear()) return { error: i18n.t("me.profile.enterYear") };
  if (now.getFullYear() - year < MIN_AGE) return { error: i18n.t("me.onboarding.ageTooYoung", { age: MIN_AGE }) };
  return { year };
}

/** Each step's first gap, in the guest's language, or the details to save. */
export function checkSignUp(
  draft: SignUpDraft,
  now: Date = new Date(),
): { details: Details; errors: null } | { details: null; errors: SignUpErrors } {
  const errors: SignUpErrors = {};
  const firstName = tidy(draft.firstName);
  const lastName = tidy(draft.lastName);
  const sex = SEXES.find((s) => s.value === draft.sex)?.value;
  const born = checkBirthYear(draft.birthYear, now);
  if (!firstName) errors.firstName = i18n.t("me.profile.needFirst");
  if (!lastName) errors.lastName = i18n.t("me.profile.enterLast");
  if (!sex) errors.sex = i18n.t("me.onboarding.pickOne");
  if ("error" in born) errors.birthYear = born.error;
  if (Object.keys(errors).length > 0 || !sex || "error" in born) return { details: null, errors };
  return { details: { firstName, lastName, sex, birthYear: born.year }, errors: null };
}

/** The years the picker offers, newest first: never one under the age floor. */
export function birthYears(now: Date = new Date()): string[] {
  const newest = now.getFullYear() - MIN_AGE;
  return Array.from({ length: 87 }, (_, i) => String(newest - i));
}
