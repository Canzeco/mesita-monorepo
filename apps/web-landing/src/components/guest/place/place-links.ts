// The place screens' addresses on the web (MESITA-6437).

import { BUSINESS_URL } from "@/components/landing/urls";
import { placeHref } from "@/lib/place-route";

/** Mesita Business's claim page for a place (MESITA-3103): the optional
 *  NEXT_PUBLIC_BUSINESS_URL, else the production app. */
export function businessClaimHref(placeId: string): string {
  const raw = process.env.NEXT_PUBLIC_BUSINESS_URL?.trim() || BUSINESS_URL;
  const base = raw.endsWith("/") ? raw.slice(0, -1) : raw;
  return `${base}/claim/${encodeURIComponent(placeId)}`;
}

export function placeContactPath(idOrSlug: string): string {
  return `${placeHref(idOrSlug)}/contact`;
}

/** The place's Upgrade page: a year of Premier, no sign-in (MESITA-6904). */
export function placeUpgradePath(idOrSlug: string): string {
  return `${placeHref(idOrSlug)}/upgrade`;
}

export function placeMenuPath(idOrSlug: string, index: number): string {
  return `${placeHref(idOrSlug)}/menu/${index}`;
}
