// The onboarding steps' plain logic (MESITA-5299, MESITA-6256): what each
// step checks, the tab's draft and the Google first name. OnboardForm.tsx
// draws; this decides.

import { isConsumerSex, tidyName, type ConsumerSex } from "@/lib/consumer-onboarding";
import { normalizeInstagramHandle } from "@mesita/place-profile/lib/instagram-handle";
import { MIN_SIGNUP_AGE } from "@/lib/utils";

/** Everything the four steps collect, held in the browser until Create account. */
export type OnboardDraft = {
  firstName: string;
  sex: ConsumerSex | "";
  /** The date of birth, YYYY-MM-DD as a date input gives it; saved as
   *  birthday and birth_year (birthdayStep, MESITA-6276). */
  birthday: string;
  instagram: string;
};

export const ONBOARD_STEP_COUNT = 4;

// ─── Each step's check ──────────────────────────────────────────────────────
// The first gap a step has, in the words the guest sees, or null when the
// step can move on. The server checks the same rules again on save.

export function nameStepError(d: OnboardDraft): string | null {
  return tidyName(d.firstName) ? null : "Tell us your first name.";
}

export function sexStepError(d: OnboardDraft): string | null {
  return isConsumerSex(d.sex) ? null : "Pick one to continue.";
}

/** The oldest birthday the field takes; before it, a typo. */
const MIN_BIRTH_YEAR = 1900;

/** The typed birthday as saved (birthday + its year, MESITA-6276), or the
 *  error. The floor is MIN_SIGNUP_AGE by the full date; the server checks it
 *  again by year (consumer-profile-update), which a 14-year-old always passes. */
export function birthdayStep(
  d: OnboardDraft,
  now: Date = new Date(),
): { birthday: string | null; birthYear: number | null; error: string | null } {
  const fail = (error: string) => ({ birthday: null, birthYear: null, error });
  const typed = d.birthday.trim();
  if (!typed) return fail("Add your birthday.");
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typed);
  if (!m) return fail("Check your birthday.");
  const [y, mo, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, day));
  const real = date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === day;
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()] as const;
  const notYet = mo > today[1] || (mo === today[1] && day > today[2]);
  const age = today[0] - y - (notYet ? 1 : 0);
  if (!real || y < MIN_BIRTH_YEAR || age < 0) return fail("Check your birthday.");
  if (age < MIN_SIGNUP_AGE) return fail(`Mesita is for ${MIN_SIGNUP_AGE} and over.`);
  return { birthday: typed, birthYear: y, error: null };
}

/** The handle as saved, null when none was typed, or the error. */
export function instagramStep(d: OnboardDraft): { handle: string | null; error: string | null } {
  if (!d.instagram.trim()) return { handle: null, error: null };
  const handle = normalizeInstagramHandle(d.instagram);
  return handle ? { handle, error: null } : { handle: null, error: "That isn't an Instagram username." };
}

/** Surely an adult by the year alone, the server's own line (social-level):
 *  a younger guest's profile is always private, so the handle is not shown. */
export function adultByYear(year: number | null, now: Date = new Date()): boolean {
  return year !== null && now.getUTCFullYear() - year >= 19;
}

// ─── The tab's draft (sessionStorage) ───────────────────────────────────────
// A reload or a tap on the bar does not wipe the answers. One key per user,
// so a "Not you? Sign out" and a new sign-in never sees the last guest's
// answers; other users' keys are dropped and a draft older than a day is
// dropped. Storage that is full or blocked is ignored.

const PREFIX = "mesita.onboard.";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

type Stored = OnboardDraft & { savedAt: number };

export function draftKey(userId: string): string {
  return `${PREFIX}${userId}`;
}

/** The saved draft for this user, after removing every other user's. */
export function readDraft(userId: string, now: number = Date.now()): Partial<OnboardDraft> | null {
  try {
    const store = window.sessionStorage;
    for (let i = store.length - 1; i >= 0; i--) {
      const key = store.key(i);
      if (key?.startsWith(PREFIX) && key !== draftKey(userId)) store.removeItem(key);
    }
    const raw = store.getItem(draftKey(userId));
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<Stored>;
    if (typeof saved.savedAt !== "number" || now - saved.savedAt > MAX_AGE_MS) {
      store.removeItem(draftKey(userId));
      return null;
    }
    return {
      firstName: typeof saved.firstName === "string" ? saved.firstName : undefined,
      sex: isConsumerSex(saved.sex) ? saved.sex : undefined,
      birthday: typeof saved.birthday === "string" ? saved.birthday : undefined,
      instagram: typeof saved.instagram === "string" ? saved.instagram : undefined,
    };
  } catch {
    return null;
  }
}

export function writeDraft(userId: string, d: OnboardDraft, now: number = Date.now()): void {
  try {
    const stored: Stored = {
      firstName: d.firstName,
      sex: d.sex,
      birthday: d.birthday,
      instagram: d.instagram,
      savedAt: now,
    };
    window.sessionStorage.setItem(draftKey(userId), JSON.stringify(stored));
  } catch {
    // Full or blocked storage: the answers just are not kept.
  }
}

export function clearDraft(userId: string): void {
  try {
    window.sessionStorage.removeItem(draftKey(userId));
  } catch {
    // Nothing to clear.
  }
}

// ─── The Google account's first name ───────────────────────────────────────
// Read on the server from the auth user's metadata: given_name when Google
// sends it, else the full name less its last word (one word is a first name).

export function googleFirstNameOf(meta: Record<string, unknown> | null | undefined): string {
  const text = (v: unknown) => (typeof v === "string" ? tidyName(v) : "");
  const given = text(meta?.given_name);
  if (given) return given;
  const full = text(meta?.full_name) || text(meta?.name);
  const cut = full.lastIndexOf(" ");
  return cut === -1 ? full : full.slice(0, cut);
}

/** The first answer each field starts with: draft, then the stored profile,
 *  then the Google first name. Only a stored full birthday prefills the
 *  date; a year alone cannot. */
export function startingDraft(
  draft: Partial<OnboardDraft> | null,
  stored: { firstName: string; birthday: string | null; sex: string },
  googleFirstName: string,
): OnboardDraft {
  return {
    firstName: draft?.firstName || stored.firstName || googleFirstName,
    sex: draft?.sex || (isConsumerSex(stored.sex) ? stored.sex : ""),
    birthday: draft?.birthday || stored.birthday || "",
    instagram: draft?.instagram ?? "",
  };
}
