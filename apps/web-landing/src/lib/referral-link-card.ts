// A REFERRAL LINK'S CARD (Pato, 2026-12-14, MESITA-6906: "every shared link
// shows its own preview image in WhatsApp"): what /r/<CODE> puts in its link
// tags, and the one read that says whether the code is live. The card's words
// stay English: a chat app's crawler has no guest language. The page's own
// lines are catalog keys (guest.referral.*). No referrer name or photo: the
// check's answer carries neither.

import type { Metadata } from "next";
import { unstable_cache } from "next/cache";

import { EFError, invokeAddEF } from "@/lib/api/_invoke";
import { displayReferralCode } from "@/lib/referral-code";
import { serverSupabase } from "@/lib/supabase/server";

/** What a code takes off when the server could not be asked. TWIN of
 *  PARTNER_DISCOUNT_PERCENT in supabase/supabase/functions/_shared/partners/
 *  code.ts; `referral-link-card.test.ts` fails when the two disagree. A read
 *  that answers uses the server's own `discount_percent`. */
export const REFERRAL_DISCOUNT_PERCENT = 20;

/** `live`: the server takes the code, and says its percent. `dead`: unknown,
 *  ended, expired, or codes are off. `unknown`: the read failed, was late or
 *  hit its limit; nothing is known. */
export type ReferralCodeState = { kind: "live"; percent: number } | { kind: "dead" } | { kind: "unknown" };

const DEAD = new Set(["not_found", "expired", "not_available"]);
/** A chat app keeps a link's first preview, so the page waits for the read. */
const READ_TIMEOUT_MS = 4000;
const KEPT_SECONDS = 600;

/** The anonymous check /add makes while a visitor types
 *  (consumer-place-create-anonymous-get, MESITA-6759). It throws when it
 *  learns nothing, so only a real answer is kept. */
async function askServer(code: string): Promise<"dead" | number> {
  try {
    const res = await invokeAddEF<{ discount_percent?: unknown }>(
      serverSupabase(),
      "consumer-place-create-anonymous-get",
      { partner_code: code },
    );
    const percent = res.discount_percent;
    return typeof percent === "number" && percent > 0 && percent < 100 ? percent : REFERRAL_DISCOUNT_PERCENT;
  } catch (err) {
    if (err instanceof EFError && err.code && DEAD.has(err.code)) return "dead";
    throw err;
  }
}

// The check counts ten a day for an address, and this server's address is
// shared by every link opened: an answer is kept ten minutes for the page
// and the image alike.
const kept = unstable_cache(askServer, ["referral-code-state"], { revalidate: KEPT_SECONDS });

/** Whether a link's code is live. Never throws. */
export async function referralCodeState(code: string): Promise<ReferralCodeState> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<ReferralCodeState>((resolve) => {
    timer = setTimeout(() => resolve({ kind: "unknown" }), READ_TIMEOUT_MS);
  });
  const read = kept(code).then(
    (answer): ReferralCodeState => (answer === "dead" ? { kind: "dead" } : { kind: "live", percent: answer }),
    (): ReferralCodeState => ({ kind: "unknown" }),
  );
  try {
    return await Promise.race([read, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The percent a card says: the server's, else the twin. Null for a dead
 *  code, which gets the site's own card. A failed read still draws the
 *  code's card: the page shows the code with no read at all, and a chat app
 *  would keep the plain card for good. */
export function referralPercent(state: ReferralCodeState): number | null {
  if (state.kind === "dead") return null;
  return state.kind === "live" ? state.percent : REFERRAL_DISCOUNT_PERCENT;
}

/** Where the code's card is drawn: a .jpg path under /og, outside the
 *  proxy's guest roots. ?v= is the design's version: chat apps keep an image
 *  by its address. */
export function referralCardImagePath(code: string): string {
  return `/og/referral/${encodeURIComponent(code)}.jpg?v=1`;
}

/** "20% off adding your restaurant to Mesita": the card's line. */
export function referralOffer(percent: number): string {
  return `${percent}% off adding your restaurant to Mesita`;
}

/** "Code PATO: 20% off adding your restaurant to Mesita". */
export function referralTitle(code: string, percent: number): string {
  return `Code ${displayReferralCode(code)}: ${referralOffer(percent)}`;
}

export function referralDescription(code: string, percent: number): string {
  return `Add your restaurant on mesita.ai or in the Mesita app with code ${displayReferralCode(code)} and pay ${percent}% less, on its first year of Premier too.`;
}

/** The code's title, description and card for the page's metadata. */
export function referralMetadata(
  code: string,
  percent: number,
  parent: { openGraph: Metadata["openGraph"] | null; twitter: Metadata["twitter"] | null },
): Metadata {
  const title = referralTitle(code, percent);
  const description = referralDescription(code, percent);
  const image = { url: referralCardImagePath(code), width: 1200, height: 630, alt: title };
  return {
    title,
    description,
    openGraph: { ...parent.openGraph, title, description, images: [image] } as Metadata["openGraph"],
    twitter: {
      ...parent.twitter,
      card: "summary_large_image",
      title,
      description,
      images: [image.url],
    } as Metadata["twitter"],
  };
}
