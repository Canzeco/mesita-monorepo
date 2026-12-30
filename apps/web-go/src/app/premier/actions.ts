"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { isPlaceId } from "@/lib/place";
import { isSession, keptPurchase, PURCHASE_COOKIE, PURCHASE_COOKIE_SECONDS, startPremier } from "@/lib/premier";

/** What the page says when no payment opened; `at` marks each try as new. */
export type StartRefusal = { reason: "busy" | "price" | "slow" | "closed" | "failed"; requestId: string | null; at: number } | null;

const REASONS: Record<string, NonNullable<StartRefusal>["reason"]> = {
  in_progress: "busy",
  price_changed: "price",
  slow_down: "slow",
  closed: "closed",
};

/** The pay button: opens Stripe's page, or says why not. */
export async function payForPremier(_before: StartRefusal, form: FormData): Promise<StartRefusal> {
  const placeId = form.get("place");
  const shownCents = Number(form.get("cents"));
  if (!isPlaceId(placeId) || !Number.isInteger(shownCents)) return { reason: "failed", requestId: null, at: Date.now() };

  // Vercel writes x-real-ip itself; what a visitor sends in it never arrives.
  const answer = await startPremier({ placeId, shownCents, visitor: (await headers()).get("x-real-ip") });
  if (!answer.ok) return { reason: REASONS[answer.code ?? ""] ?? "failed", requestId: answer.requestId, at: Date.now() };

  const { url, session_id: sessionId } = answer.data;
  if (typeof url !== "string" || !url.startsWith("https://")) return { reason: "failed", requestId: null, at: Date.now() };
  if (isSession(sessionId)) {
    (await cookies()).set(PURCHASE_COOKIE, keptPurchase(placeId, sessionId), {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/premier",
      maxAge: PURCHASE_COOKIE_SECONDS,
    });
  }
  redirect(url);
}
