"use server";

// Views: the counts and analytics, and the log of who opened the place.
// Server actions over business-* Edge Functions; the shared core is
// lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";
import type { MonitorPeriod } from "@/lib/monitor-period";

// ── Views (MESITA-3206) ──────────────────────────

/** One day: `impressions` is the page's Views, `views` its Opens. `impressions`
 *  is absent from an older server. */
export type PlaceViewsDay = { day: string; impressions?: number; views: number; likes: number; shares: number };
/** Where the card was seen (MESITA-7542). */
export type PlaceViewsSources = { home: number; search: number; memo: number; social: number };

/** Synthesized by the EF from the raw view events on every load (MESITA-4675). */
type PlaceViewsAnalytics = {
  views: number;
  /** Signed-out opens (MESITA-4678): never customers. */
  anonymous: number;
  viewers: number;
  returning: number;
  views7d: number;
  views30d: number;
  viewers30d: number;
};

export type PlaceViews = {
  /** The card on a guest's screen: what the page calls Views (MESITA-7470);
   *  `views` is a profile open, the page's Opens. Null from an older server. */
  impressions: number | null;
  views: number;
  likes: number;
  shares: number;
  timezone: string;
  days: PlaceViewsDay[];
  /** Null from an older server. */
  sources: PlaceViewsSources | null;
  analytics: PlaceViewsAnalytics;
};

const NO_ANALYTICS: PlaceViewsAnalytics = { views: 0, anonymous: 0, viewers: 0, returning: 0, views7d: 0, views30d: 0, viewers30d: 0 };

export async function getPlaceViews(placeId: string, period?: MonitorPeriod | null): Promise<Result<PlaceViews>> {
  const r = await efInvoke<PlaceViews>("business-place-views-get", { place_id: placeId, ...(period ? { period } : {}) });
  if (!r.ok) return fail(r);
  const { impressions, views, likes, shares, timezone, days, sources, analytics } = r.data;
  return {
    ok: true,
    data: { impressions: impressions ?? null, views, likes, shares, timezone, days: days ?? [], sources: sources ?? null, analytics: analytics ?? { ...NO_ANALYTICS, views } },
  };
}

// ── Views log (MESITA-3213) ──────────────────────

export type PlaceViewEvent = {
  /** The stored kinds; `saved` reads "liked". */
  kind: "viewed" | "saved" | "shared";
  at: string;
  /** The viewer's per-place customer key (MESITA-4538). */
  customer: string | null;
  /** A member who is not Public (MESITA-8185): no name, and `day` is all the
   *  time there is. */
  private?: true;
  day?: string;
  person: {
    name: string;
    avatarUrl: string | null;
    handle: string | null;
    followers: number;
    instagram: boolean;
  };
};

/** The two pages over the log (MESITA-7262): Views is opens, Likes is likes. */
export type ViewsList = "views" | "likes";

export type PlaceViewsLog = { events: PlaceViewEvent[]; next: string | null };

export async function listPlaceViewsLog(
  placeId: string,
  list: ViewsList,
  before?: string,
  customer?: string | null,
  period?: MonitorPeriod | null,
): Promise<Result<PlaceViewsLog>> {
  const r = await efInvoke<PlaceViewsLog>("business-place-views-log-list", {
    place_id: placeId,
    list,
    ...(period ? { period } : {}),
    ...(before ? { before } : {}),
    ...(customer ? { customer } : {}),
  });
  if (!r.ok) return fail(r);
  return { ok: true, data: { events: r.data.events ?? [], next: r.data.next ?? null } };
}
