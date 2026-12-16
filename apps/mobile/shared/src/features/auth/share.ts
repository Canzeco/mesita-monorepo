import * as Crypto from "expo-crypto";
import { z } from "zod";

import { callEdge } from "@/lib/edge";
import { plain } from "@/lib/storage";

import { getSession } from "./store";

// WHO SHARED A LINK (MESITA-5060, the deleted web guest app's lib/share-code.ts; native since
// MESITA-6289). Every place link a guest shares carries their code, `?s=`.
// A friend who opens one in the app:
//
//   1. records one open (consumer-share-open-track): code, place and a
//      random id for this install; never an account, never a location;
//   2. keeps the code for 30 days, first link wins, until sign-in hands it
//      to consumer-phone-signin, which credits a NEW account once. Sent
//      once: a sign-in the server took clears it.
//
// A guest already signed in captures nothing: there is no sign-in to credit.

const SHARE_PARAM = "s";
const CLAIM_KEY = "mesita.share.claim";
const VISITOR_KEY = "mesita.visitor";
const CLAIM_MS = 30 * 86_400_000;

export type ShareClaim = { code: string; place: string | null; opened_at: string };

const claimSchema = z.object({ code: z.string(), place: z.string().nullable(), opened_at: z.string() });

function isShareCode(v: unknown): v is string {
  return typeof v === "string" && /^[a-z0-9]{8}$/.test(v);
}

/** The place a link names, from a /place/<id or slug> path. Pure. */
function placeRefOf(pathname: string): string | null {
  const m = /^\/place\/([^/?#]+)/.exec(pathname);
  if (!m) return null;
  let ref = m[1];
  try {
    ref = decodeURIComponent(ref);
  } catch {
    return null;
  }
  return /^[A-Za-z0-9-]{1,120}$/.test(ref) && ref !== "google" ? ref : null;
}

/** The claim kept on this install, or null (none, unreadable, or older than
 *  30 days). */
export async function readShareClaim(now: number = Date.now()): Promise<ShareClaim | null> {
  const raw = await plain.get(CLAIM_KEY).catch(() => null);
  if (!raw) return null;
  try {
    const claim = claimSchema.parse(JSON.parse(raw));
    if (!isShareCode(claim.code) || now - Date.parse(claim.opened_at) > CLAIM_MS) return null;
    return claim;
  } catch {
    return null;
  }
}

export async function clearShareClaim(): Promise<void> {
  await plain.remove(CLAIM_KEY).catch(() => undefined);
}

async function visitorId(): Promise<string | null> {
  try {
    const kept = await plain.get(VISITOR_KEY);
    if (kept && /^[A-Za-z0-9_-]{8,64}$/.test(kept)) return kept;
    const made = Crypto.randomUUID().replace(/-/g, "");
    await plain.set(VISITOR_KEY, made);
    return made;
  } catch {
    return null;
  }
}

/** An incoming link: when it carries a share code, keep the code for sign-in
 *  (first link wins) and record the open. Never throws, never awaited by the
 *  router. */
export async function captureShareLink(address: string): Promise<void> {
  try {
    if (getSession().guestId !== null) return;
    const url = new URL(address.startsWith("/") ? `https://mesita.ai${address}` : address);
    const code = url.searchParams.get(SHARE_PARAM);
    if (!isShareCode(code)) return;
    const web = url.protocol === "https:" || url.protocol === "http:";
    const pathname = web ? url.pathname : `/${url.hostname}${url.pathname}`;
    const place = placeRefOf(pathname);
    if (!(await readShareClaim())) {
      const claim: ShareClaim = { code, place, opened_at: new Date().toISOString() };
      await plain.set(CLAIM_KEY, JSON.stringify(claim));
    }
    const visitor = await visitorId();
    if (!visitor) return;
    await callEdge("consumer-share-open-track", { code, visitor, ...(place ? { place } : {}) }, z.object({}).passthrough());
  } catch {
    // A count that could not be made is not the visitor's problem.
  }
}
