import { cookies } from "next/headers";
import { cookieRules } from "./session";

// What someone chose on the way to a request, kept 24 hours so leaving to read
// the code, or Back, loses nothing. Server only.

const DRAFT_COOKIE = "go_table";
const CODE_COOKIE = "go_code";
const DAY_SECONDS = 24 * 60 * 60;

export type Draft = {
  place: string;
  date: string;
  time: string;
  people: number;
  /** One per choice of day, time and people: pressing twice asks once. */
  request: string;
  first: string;
  last: string;
};

/** The number a code went to, and when. */
export type CodeSent = { phone: string; at: number };

async function read<T>(name: string): Promise<Partial<T> | null> {
  try {
    return JSON.parse((await cookies()).get(name)?.value ?? "") as Partial<T> | null;
  } catch {
    return null;
  }
}

const text = (v: unknown) => (typeof v === "string" ? v : "");

/** The choices kept for this place, or null. */
export async function readDraft(placeId: string): Promise<Draft | null> {
  const d = await read<Draft>(DRAFT_COOKIE);
  if (!d || d.place !== placeId || !text(d.date) || !text(d.time) || !text(d.request) || !Number.isInteger(d.people)) return null;
  return { place: placeId, date: text(d.date), time: text(d.time), people: d.people as number, request: text(d.request), first: text(d.first), last: text(d.last) };
}

export async function keepDraft(draft: Draft): Promise<void> {
  (await cookies()).set(DRAFT_COOKIE, JSON.stringify(draft), cookieRules(DAY_SECONDS));
}

export async function dropDraft(): Promise<void> {
  (await cookies()).set(DRAFT_COOKIE, "", cookieRules(0));
}

export async function readCodeSent(): Promise<CodeSent | null> {
  const c = await read<CodeSent>(CODE_COOKIE);
  return c && text(c.phone) && typeof c.at === "number" ? { phone: text(c.phone), at: c.at } : null;
}

export async function keepCodeSent(sent: CodeSent | null): Promise<void> {
  (await cookies()).set(CODE_COOKIE, sent ? JSON.stringify(sent) : "", cookieRules(sent ? DAY_SECONDS : 0));
}
