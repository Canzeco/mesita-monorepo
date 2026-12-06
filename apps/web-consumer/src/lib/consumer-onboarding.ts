// TWO predicates, not one — the signup gate and the booking gate ask
// different questions (MESITA-1806).
//
// `consumerCanBrowse` is what /sign collects before the app opens at all:
// the first name, year of birth (MESITA-4302; since MESITA-6256 the guest
// types an age and it is stored as this year − age; MIN_SIGNUP_AGE is a ToS
// floor, and an age gate is only worth anything at account creation), and
// sex (MESITA-1829). The last name left this gate with MESITA-6256 (Pato,
// 2026-12-06: "Name (don't ask last name)"), reversing MESITA-4090.
//
// The booking gate is where the last name is asked now:
// consumer-reservation-create enforces it; `consumerNeedsLastName` is how
// the booking form asks. The
// place books the table under the guest's full name and the host system keys
// on "last name + party size", and
// when the restaurant calls back, agent-reservation-get finds the
// booking by fuzzy first/last match. A first-name-only profile books a table
// nobody can find — so the last name is still REQUIRED to book, just asked
// where the guest can see why.
//
// SEX IS BACK IN `consumerCanBrowse`, AND REQUIRED (Pato, MESITA-1829). This
// reverses MESITA-1806, which moved it to /me/profile as "segmentation
// nothing downstream breaks without".
//
// What 1806 missed is that something downstream ALREADY PRINTED IT. The
// Passport document (deleted at MESITA-2043) built `age · sex · country`, and that line is a `.filter(Boolean).join(" · ")` — so every
// account created after 1806 renders "27 · 🇲🇽 México" with the hole
// INVISIBLE rather than absent. No gap, no prompt, no way to learn the field
// exists; the only surface that asks is the Edit-profile sheet, which is not
// a place anyone goes. A field that one surface prints and no surface
// collects is the drift this reverses, not a preference about form length.
//
// It is required rather than optional-with-skip because Pato asked for it
// twice after the optional version was recommended. The cost is recorded
// where it lands: `consumers_sex_check` allows male|female|other
// (20261124123000, MESITA-4854; male|female from MESITA-727 until then).
//
// Adding it to the gate re-onboards any profile that lacks it. Verified
// against live data before shipping: 1 consumer, sex already set, 0 bounced.
//
// Mirrored by:
//   • supabase/functions/consumer-phone-signin       (routing hint = canBrowse)
//   • apps/mobile-consumer features/auth/model.ts    (isComplete)
//   • supabase/functions/consumer-reservation-create (last name — the REAL booking gate)
// Change one, change them all. The drift alarm for the routing hint lives in
// __tests__/onboarding-gate.test.ts and greps the EF for the gate's fields.

import { MIN_SIGNUP_AGE } from "@/lib/utils";

type OnboardableProfile = {
  first_name?: string | null;
  last_name?: string | null;
  birth_year?: number | null;
  /** Legacy date; read only as a fallback year for an older cached row. */
  birthday?: string | null;
  sex?: string | null;
};

// ─── Name: First name and Last name (MESITA-4312) ──────────────────────────
// Two stored halves since MESITA-4312. Onboarding asks only the first
// (MESITA-6256); the booking asks the last when it is missing (the host
// system keys on it; agent-reservation-get matches first + last).

/** The two stored halves as one line ("Patricio Canseco"). */
export function joinName(
  first: string | null | undefined,
  last: string | null | undefined,
): string {
  return [first?.trim(), last?.trim()].filter(Boolean).join(" ");
}

/** A name half as saved: trimmed, inner runs of spaces made one. */
export function tidyName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

// ─── Year of birth (MESITA-4302) ────────────────────────────────────────────
// The floor is by year alone: current year − birth_year >= MIN_SIGNUP_AGE.
// Off by up to a year, accepted in MESITA-4248. consumer-profile-update
// enforces the same rule (parseBirthYear).

/** The stored year, or the year of a legacy birthday on an older row. */
export function birthYearOf(
  profile: OnboardableProfile | null | undefined,
): number | null {
  if (typeof profile?.birth_year === "number") return profile.birth_year;
  const y = Number(profile?.birthday?.slice(0, 4));
  return Number.isInteger(y) && y > 1900 ? y : null;
}

/** The years the picker offers, newest allowed first, 87 years (back to age MIN_SIGNUP_AGE + 86). */
export function birthYearOptions(now: Date = new Date()): number[] {
  const newest = now.getFullYear() - MIN_SIGNUP_AGE;
  return Array.from({ length: 87 }, (_, i) => newest - i);
}

/** True when the year clears the age floor. */
export function birthYearOldEnough(
  year: number,
  now: Date = new Date(),
): boolean {
  return now.getFullYear() - year >= MIN_SIGNUP_AGE;
}

/** The values `consumers.sex` accepts (20261124123000), the whole vocabulary — every surface that offers a
 *  choice offers these, in this order, and nothing invents another. */
export const CONSUMER_SEXES = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "other", label: "Other" },
] as const;

export type ConsumerSex = (typeof CONSUMER_SEXES)[number]["value"];

/** True for a value the DB will actually store. Guards the form before it
 *  sends, so a legacy row holding something else can't be echoed back. */
export function isConsumerSex(value: unknown): value is ConsumerSex {
  return CONSUMER_SEXES.some((s) => s.value === value);
}

/** The signup gate: enough to open the app. Mirrors consumer-phone-signin.
 *  No last name (MESITA-6256): the booking asks for it. */
export function consumerCanBrowse(
  profile: OnboardableProfile | null | undefined,
): boolean {
  return Boolean(
    profile?.first_name?.trim() &&
    birthYearOf(profile) !== null &&
    isConsumerSex(profile?.sex),
  );
}

// The gate's field list, in order. Since MESITA-6256 the form asks them one
// per step (app/onboard/OnboardForm.tsx: Name · Sex · Age, then Instagram)
// and writes once, on Create account; a partial profile prefills whatever is
// already stored.

type OnboardFieldKey = "first_name" | "sex" | "birth_year";

type OnboardField = {
  readonly key: OnboardFieldKey;
  readonly label: string;
  /** Optional hint under the label (birthday age floor, etc.). */
  readonly hint: string | null;
};

export const ONBOARD_FIELDS: readonly OnboardField[] = [
  { key: "first_name", label: "First name", hint: null },
  { key: "sex", label: "Sex", hint: null },
  {
    key: "birth_year",
    label: "Age",
    hint: `You must be ${MIN_SIGNUP_AGE} or over.`,
  },
];

/**
 * The one field the reservation flow may still have to ask for. Only the last
 * name on purpose: onboarding never asks it (MESITA-6256), and a profile that
 * fails canBrowse is bounced to /sign by the (shell) gate and never reaches a
 * booking form, so the only gap a booking surface has to close is this one. consumer-reservation-create is the
 * real gate.
 */
export function consumerNeedsLastName(
  profile: OnboardableProfile | null | undefined,
): boolean {
  return !profile?.last_name?.trim();
}

/** The EF code consumer-reservation-create returns when the gate bites. */
export const LAST_NAME_REQUIRED_CODE = "last_name_required";
