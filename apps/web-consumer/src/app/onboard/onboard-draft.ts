// The onboarding steps' plain logic (MESITA-5299): what each step checks, the
// tab's draft and the Google name split. OnboardForm.tsx draws; this decides.

import { birthYearOldEnough, isConsumerSex, tidyName, type ConsumerSex } from "@/lib/consumer-onboarding";
import { normalizeInstagramHandle } from "@mesita/place-profile/lib/instagram-handle";
import { parsePhone } from "@/lib/phone-number";
import { MIN_SIGNUP_AGE } from "@/lib/utils";

/** Everything the four steps collect, held in the browser until Create account. */
export type OnboardDraft = {
  firstName: string;
  lastName: string;
  sex: ConsumerSex | "";
  birthYear: number | null;
  countryCode: string;
  localPhone: string;
  instagram: string;
};

export const ONBOARD_STEP_COUNT = 4;

// ─── Each step's check ──────────────────────────────────────────────────────
// The first gap a step has, in the words the guest sees, or null when the
// step can move on. The server checks the same rules again on save.

export function nameStepError(d: OnboardDraft): string | null {
  if (!tidyName(d.firstName)) return "Tell us your first name.";
  if (!tidyName(d.lastName)) return "Add your last name too.";
  return null;
}

export function aboutStepError(d: OnboardDraft, now: Date = new Date()): string | null {
  if (!isConsumerSex(d.sex)) return "Pick one to continue.";
  if (d.birthYear === null) return "Pick your year of birth.";
  if (!birthYearOldEnough(d.birthYear, now)) return `You must be at least ${MIN_SIGNUP_AGE} to use Mesita.`;
  return null;
}

/** The typed number as E.164, null when none was typed, or the error. */
export function phoneStep(d: OnboardDraft): { phone: string | null; error: string | null } {
  if (!d.localPhone.trim()) return { phone: null, error: null };
  const parsed = parsePhone(d.countryCode, d.localPhone);
  return parsed.ok ? { phone: parsed.e164, error: null } : { phone: null, error: parsed.error };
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
// answers; other users' keys are dropped, a draft older than a day is
// dropped, and the phone is never stored (the most sensitive field, and
// quick to type again). Storage that is full or blocked is ignored.

const PREFIX = "mesita.onboard.";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

type Stored = Omit<OnboardDraft, "localPhone"> & { savedAt: number };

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
      lastName: typeof saved.lastName === "string" ? saved.lastName : undefined,
      sex: isConsumerSex(saved.sex) ? saved.sex : undefined,
      birthYear: typeof saved.birthYear === "number" ? saved.birthYear : undefined,
      countryCode: typeof saved.countryCode === "string" ? saved.countryCode : undefined,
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
      lastName: d.lastName,
      sex: d.sex,
      birthYear: d.birthYear,
      countryCode: d.countryCode,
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

// ─── The Google account's name ──────────────────────────────────────────────
// Read on the server from the auth user's metadata: given_name/family_name
// when Google sends them, else the full name split on its last space (one
// word is a first name only).

export function googleNameOf(meta: Record<string, unknown> | null | undefined): { first: string; last: string } {
  const text = (v: unknown) => (typeof v === "string" ? tidyName(v) : "");
  const given = text(meta?.given_name);
  const family = text(meta?.family_name);
  if (given || family) return { first: given, last: family };
  const full = text(meta?.full_name) || text(meta?.name);
  if (!full) return { first: "", last: "" };
  const cut = full.lastIndexOf(" ");
  return cut === -1 ? { first: full, last: "" } : { first: full.slice(0, cut), last: full.slice(cut + 1) };
}

/** The first answer each field starts with: draft, then the stored profile,
 *  then the Google name. */
export function startingDraft(
  draft: Partial<OnboardDraft> | null,
  stored: { firstName: string; lastName: string; birthYear: number | null; sex: string },
  google: { first: string; last: string },
): OnboardDraft {
  return {
    firstName: draft?.firstName || stored.firstName || google.first,
    lastName: draft?.lastName || stored.lastName || google.last,
    sex: draft?.sex || (isConsumerSex(stored.sex) ? stored.sex : ""),
    birthYear: draft?.birthYear ?? stored.birthYear,
    countryCode: draft?.countryCode || "MX",
    localPhone: "",
    instagram: draft?.instagram ?? "",
  };
}
