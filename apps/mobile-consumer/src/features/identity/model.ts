import type { Profile } from "@/features/auth";
import i18n from "@/lib/i18n/config";

export const MIN_AGE = 14;

export const SEXES = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "other", label: "Other" },
] as const;
export type Sex = (typeof SEXES)[number]["value"];

/** What a save writes. Sign-up sends no last name (MESITA-6256), so a
 *  stored one stays; Me › Profile always sends it. */
export type Details = { firstName: string; lastName?: string; sex: Sex; birthYear: number };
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
    (d.lastName === undefined || profile.lastName === d.lastName) &&
    profile.sex === d.sex &&
    profile.birthYear === d.birthYear
  );
}

// ─── Sign-up (MESITA-6256): first name · sex · age ─────────────────────────
// The web's onboard-draft.ts: the age is typed and saved as
// birth_year = this year − age; no last name (the booking asks it).

const MAX_AGE = 120;

export type SignUpDraft = { firstName: string; sex: string; age: string };
export type SignUpErrors = Partial<Record<keyof SignUpDraft, string>>;

/** A stored profile as the answers each step starts with. */
export function signUpDraftOf(p: Profile | undefined, now: Date = new Date()): SignUpDraft {
  return {
    firstName: p?.firstName ?? "",
    sex: p?.sex ?? "",
    age: p?.birthYear ? String(now.getFullYear() - p.birthYear) : "",
  };
}

/** Each step's first gap, in the guest's language, or the details to save. */
export function checkSignUp(
  draft: SignUpDraft,
  now: Date = new Date(),
): { details: Details; errors: null } | { details: null; errors: SignUpErrors } {
  const errors: SignUpErrors = {};
  const firstName = tidy(draft.firstName);
  const sex = SEXES.find((s) => s.value === draft.sex)?.value;
  const typed = draft.age.trim();
  const age = /^\d{1,3}$/.test(typed) ? Number(typed) : null;
  if (!firstName) errors.firstName = i18n.t("me.profile.needFirst");
  if (!sex) errors.sex = i18n.t("me.onboarding.pickOne");
  if (!typed) errors.age = i18n.t("me.onboarding.ageEmpty");
  else if (age === null || age > MAX_AGE) errors.age = i18n.t("me.onboarding.ageCheck");
  else if (age < MIN_AGE) errors.age = i18n.t("me.onboarding.ageTooYoung", { age: MIN_AGE });
  if (Object.keys(errors).length > 0 || !sex || age === null) return { details: null, errors };
  return { details: { firstName, sex, birthYear: now.getFullYear() - age }, errors: null };
}

/** The years the picker offers, newest first: never one under the age floor. */
export function birthYears(now: Date = new Date()): string[] {
  const newest = now.getFullYear() - MIN_AGE;
  return Array.from({ length: 87 }, (_, i) => String(newest - i));
}
