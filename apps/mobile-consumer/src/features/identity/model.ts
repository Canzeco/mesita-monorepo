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
export type Details = { firstName: string; lastName?: string; sex: Sex; birthYear: number; birthday?: string };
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

// ─── Sign-up (MESITA-6256, MESITA-6277): first name · sex · birthday ───────
// The web's onboard-draft.ts birthdayStep: the date of birth is picked and
// saved as birthday and birth_year; the floor is MIN_AGE by the full date.
// No last name (the booking asks it).

const MIN_BIRTH_YEAR = 1900;

export type SignUpDraft = { firstName: string; sex: string; birthday: string };
export type SignUpErrors = Partial<Record<keyof SignUpDraft, string>>;

/** A stored profile as the answers each step starts with. Only a stored
 *  full birthday prefills the date; a year alone cannot. */
export function signUpDraftOf(p: Profile | undefined, googleFirstName: string = ""): SignUpDraft {
  return { firstName: p?.firstName || googleFirstName, sex: p?.sex ?? "", birthday: p?.birthday ?? "" };
}

/** The Google account's first name (the web's googleFirstNameOf): given_name
 *  when Google sends it, else the full name less its last word. Apple and the
 *  phone send none. Pure. */
export function googleFirstNameOf(meta: Record<string, unknown> | null | undefined): string {
  const text = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
  const given = text(meta?.given_name);
  if (given) return given;
  const full = text(meta?.full_name) || text(meta?.name);
  const cut = full.lastIndexOf(" ");
  return cut === -1 ? full : full.slice(0, cut);
}

/** The birthday as saved and its year, or the error in the guest's language. */
export function checkBirthday(typed: string, now: Date = new Date()): { birthday: string; year: number } | { error: string } {
  const value = typed.trim();
  if (!value) return { error: i18n.t("me.onboarding.birthdayEmpty") };
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return { error: i18n.t("me.onboarding.birthdayCheck") };
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  const real = date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
  const notYet = mo > now.getMonth() + 1 || (mo === now.getMonth() + 1 && d > now.getDate());
  const age = now.getFullYear() - y - (notYet ? 1 : 0);
  if (!real || y < MIN_BIRTH_YEAR || age < 0) return { error: i18n.t("me.onboarding.birthdayCheck") };
  if (age < MIN_AGE) return { error: i18n.t("me.onboarding.ageTooYoung", { age: MIN_AGE }) };
  return { birthday: value, year: y };
}

/** A picked Date as the YYYY-MM-DD it saves, by its local calendar day. */
export function isoDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Each step's first gap, in the guest's language, or the details to save. */
export function checkSignUp(
  draft: SignUpDraft,
  now: Date = new Date(),
): { details: Details; errors: null } | { details: null; errors: SignUpErrors } {
  const errors: SignUpErrors = {};
  const firstName = tidy(draft.firstName);
  const sex = SEXES.find((s) => s.value === draft.sex)?.value;
  const born = checkBirthday(draft.birthday, now);
  if (!firstName) errors.firstName = i18n.t("me.profile.needFirst");
  if (!sex) errors.sex = i18n.t("me.onboarding.pickOne");
  if ("error" in born) errors.birthday = born.error;
  if (Object.keys(errors).length > 0 || !sex || "error" in born) return { details: null, errors };
  return { details: { firstName, sex, birthYear: born.year, birthday: born.birthday }, errors: null };
}

/** The years the picker offers, newest first: never one under the age floor. */
export function birthYears(now: Date = new Date()): string[] {
  const newest = now.getFullYear() - MIN_AGE;
  return Array.from({ length: 87 }, (_, i) => String(newest - i));
}
