// consumer-activity-list's feed (MESITA-5448): the viewer's standing,
// the latest-events cap, the blocks, and the page walk over
// place_activity_feed with the place cards (readCards: guest-visible places only).
//
// THE CURSOR (MESITA-6190) is sealed (activity-cursor.ts) and names the last
// row the page held: (created_at, consumer_id, place_id, kind), the order of
// place_activity_feed, so events sharing a time are never skipped; and `n`, how
// many events the walk has delivered, which the latest-events cap counts on
// (the client's `shown` counts only for a cursor from before this change). A
// signed-out visitor walks on the same sealed cursor: it shows no time.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { failWithRequestId, json } from "../core/http.ts";
import type { AuthedUser } from "../core/auth.ts";
import { haversineKm } from "../core/geo.ts";
import { type ActivityRow, anonymousFeedEvents, type FeedEvent, feedEvents } from "./place-activity.ts";
import { type Card, readCards, readViewer, withInstagramProof } from "./place-activity-read.ts";
import { loadDiscoveryConfig } from "../discovery/discovery-config.ts";
import type { SocialConfig } from "../discovery/discovery-social-config.ts";
import { proximityFromDistance } from "../discovery/pipeline-signals.ts";
import { finiteOrNull } from "../core/input.ts";
import { type FeedCursor, openCursor, sealCursor } from "./activity-cursor.ts";
import { readBlockedMembers } from "./social-blocks.ts";

const PAGE_ITEMS = 20;
const SCAN_ROWS = 50;
const MAX_SCANS = 6;

/** Scans of SCAN_ROWS the ranked pool may read: 1,000 rows, twice the
 *  largest Latest events cap. */
const POOL_MAX_SCANS = 20;
/** A ranked page's cursor carries this kind: it names a position, not a row. */
const RANKED_CURSOR_KIND = "ranked";
/** A city's circle, km: the bounds Home's city question takes. */
const CITY_RADIUS_MAX_KM = 200;

export type ActivityFeedBody = {
  lat?: number;
  lng?: number;
  /** A picked city's circle around lat/lng (MESITA-6938): only events at
   *  places inside it, newest first, no distance on the row. */
  radiusKm?: number;
  before?: unknown;
  place_id?: string;
  shown?: number;
};

type Ranked = FeedEvent & { distanceKm: number | null; place: Card };

/** Recency × Proximity (MESITA-6938): a day-old event at the guest's point
 *  scores ½ at a 24 h half-life; the same event at the half distance ¼. */
export function socialScore(
  ageHours: number,
  distanceKm: number | null,
  social: Pick<SocialConfig, "feedHalfKm" | "feedDistanceExp" | "feedHalfLifeHours">,
  hasPoint: boolean,
): number {
  const recency = Math.pow(0.5, Math.max(0, ageHours) / social.feedHalfLifeHours);
  if (!hasPoint) return recency;
  const proximity = distanceKm == null ? 0 : proximityFromDistance(distanceKm, social.feedHalfKm, social.feedDistanceExp);
  return recency * proximity;
}

/** Sort by score, highest first; equal scores keep the pool's order (newest first). */
function rankPool<T>(pool: T[], score: (item: T) => number): T[] {
  return pool
    .map((item, i) => ({ item, i, s: score(item) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map(({ item }) => item);
}

/** One page of the Social feed, all places near the guest or one place's. */
export async function listActivityFeed(
  ctx: { admin: SupabaseClient; user: AuthedUser | null; serviceKey: string },
  input: { body: ActivityFeedBody; before: unknown; placeId: string | null },
): Promise<Response> {
  const { admin, user, serviceKey } = ctx;
  const { body, before, placeId } = input;
  const viewer = user ? "member" : "anonymous";
  const lat = finiteOrNull(body.lat);
  const lng = finiteOrNull(body.lng);
  const hasPoint = lat != null && lng != null;
  const seen = user ? await readViewer(admin, user.id) : { ok: true as const, blocked: null, canSee: false };
  if (!seen.ok) return failWithRequestId("consumer-activity-list", "Couldn't load the feed. Try again.", seen.error);
  // A private member sees nobody (MESITA-4854); the app says why.
  if (seen.blocked) return json({ ok: true, viewer, items: [], next: null, blocked: seen.blocked });
  const canSee = seen.canSee;
  const who = { viewer: user?.id ?? "anonymous", scope: placeId ?? "" };
  const opened = before == null ? null : await openCursor(serviceKey, before, who);
  // A member's cursor is always one this server sealed. A signed-out visitor
  // may still hold the word "more" from before the sealed cursor: that walk
  // pages by the count they hold.
  if (before != null && opened == null && user) return json({ ok: false, error: "before is not a cursor" }, 400);
  const shown = typeof body.shown === "number" && Number.isFinite(body.shown) ? Math.max(0, Math.floor(body.shown)) : 0;
  const delivered = opened ? opened.n : user ? 0 : shown;
  const social = placeId ? null : (await loadDiscoveryConfig(admin)).social;
  const latest = social ? social.latestEvents : Number.POSITIVE_INFINITY;
  const room = latest - delivered;
  if (room <= 0) return json({ ok: true, viewer, items: [], next: null });
  const pageItems = Math.min(PAGE_ITEMS, room);
  // Blocks work both ways, and a failed read is a failed feed (MESITA-6190).
  let hidden = new Set<string>();
  if (user) {
    const blocks = await readBlockedMembers(admin, user.id);
    if (!blocks.ok) return json({ ok: false, error: blocks.error }, 500);
    hidden = blocks.hidden;
  }

  if (!placeId) {
    return await rankedFeed(
      { admin, user, serviceKey, canSee, hidden, viewer, who },
      { body, lat, lng, hasPoint, opened, delivered, social: social! },
    );
  }

  const items: Array<FeedEvent & { distanceKm: number | null; place: Card }> = [];
  let cursor: { at: string; consumerId: string; placeId: string; kind: string } | null = opened;
  // Signed out with only a count (MESITA-4750): the events already held are skipped.
  let skip = user || opened ? 0 : shown;
  const next = (row: { at: string; consumerId: string; placeId: string; kind: string }, n: number) =>
    sealCursor(serviceKey, { ...row, n, ...who } satisfies FeedCursor);
  for (let scan = 0; scan < MAX_SCANS; scan++) {
    const feedRes = await admin.rpc("place_activity_feed", {
      p_limit: SCAN_ROWS,
      ...(cursor
        ? {
          p_before: cursor.at,
          p_before_consumer: cursor.consumerId,
          p_before_place: cursor.placeId,
          p_before_kind: cursor.kind,
        }
        : {}),
      ...(placeId ? { p_place_id: placeId } : {}),
    });
    if (feedRes.error) return failWithRequestId("consumer-activity-list", "Couldn't load the feed. Try again.", feedRes.error.message);
    // MESITA-5296: Verified or Not verified beside each shown handle.
    const rawRows = await withInstagramProof(admin, (feedRes.data ?? []) as ActivityRow[]);
    const rows = user ? rawRows.filter((row) => !hidden.has(row.consumer_id)) : rawRows;
    // One event per row, in the SQL's order.
    const events = rows.flatMap((row) => {
      const [e] = user ? feedEvents([row], user.id, canSee) : anonymousFeedEvents([row]);
      return e ? [{ row, e }] : [];
    });
    const cardsRes = await readCards(admin, [...new Set(events.map(({ e }) => e.placeId))]);
    if (!cardsRes.ok) return failWithRequestId("consumer-activity-list", "Couldn't load the feed. Try again.", cardsRes.error);
    for (const { row, e } of events) {
      const place = cardsRes.cards.get(e.placeId);
      if (!place) continue;
      const km = hasPoint
        ? haversineKm(lat, lng, finiteOrNull(place.lat), finiteOrNull(place.lng))
        : Number.POSITIVE_INFINITY;
      const distanceKm = Number.isFinite(km) ? km : null;
      if (skip > 0) {
        skip--;
        continue;
      }
      items.push({ ...e, distanceKm, place });
      if (items.length === pageItems) {
        // The latest-events cap ends the feed here (MESITA-4572).
        const capped = pageItems === room;
        return json({
          ok: true,
          viewer,
          items,
          next: capped
            ? null
            : await next(
              { at: row.created_at, consumerId: row.consumer_id, placeId: e.placeId, kind: row.kind },
              delivered + items.length,
            ),
        });
      }
    }
    // Fewer rows than the scan asked for (before any block was dropped): the
    // feed ends here.
    if (rawRows.length < SCAN_ROWS) return json({ ok: true, viewer, items, next: null });
    const last = rawRows[rawRows.length - 1];
    cursor = { at: last.created_at, consumerId: last.consumer_id, placeId: last.place_id ?? "", kind: last.kind };
  }
  // The scans ran out on full pages: the feed goes on from the last row read.
  return json({
    ok: true,
    viewer,
    items,
    next: cursor ? await next(cursor, delivered + items.length) : null,
  });
}

/** Home › Social, ranked (MESITA-6938). The pool is the newest
 *  `latestEvents` events the viewer may see, read once at `asOf`. At a point
 *  they are ordered by Recency × Proximity with no radius; with no point by
 *  time alone; in a city's circle by time alone, and the row carries no
 *  distance. A page is a slice of that order: the sealed cursor holds the
 *  pool's time and how many events were delivered, so an event newer than the
 *  first read waits for the next refresh and the order never shifts while the
 *  guest scrolls. */
async function rankedFeed(
  ctx: {
    admin: SupabaseClient;
    user: AuthedUser | null;
    serviceKey: string;
    canSee: boolean;
    hidden: Set<string>;
    viewer: "member" | "anonymous";
    who: { viewer: string; scope: string };
  },
  input: {
    body: ActivityFeedBody;
    lat: number | null;
    lng: number | null;
    hasPoint: boolean;
    opened: FeedCursor | null;
    delivered: number;
    social: SocialConfig;
  },
): Promise<Response> {
  const { admin, user, serviceKey, canSee, hidden, viewer, who } = ctx;
  const { body, lat, lng, hasPoint, opened, delivered, social } = input;
  const radius = finiteOrNull(body.radiusKm);
  const city = hasPoint && radius != null && radius > 0 ? Math.min(radius, CITY_RADIUS_MAX_KM) : null;
  const asOf = opened?.at ?? new Date().toISOString();
  const asOfMs = Date.parse(asOf);

  const pool: Array<Ranked & { ageHours: number }> = [];
  let cursor: { at: string; consumerId: string; placeId: string; kind: string } | null = null;
  for (let scan = 0; scan < POOL_MAX_SCANS && pool.length < social.latestEvents; scan++) {
    const feedRes = await admin.rpc("place_activity_feed", {
      p_limit: SCAN_ROWS,
      ...(cursor
        ? {
          p_before: cursor.at,
          p_before_consumer: cursor.consumerId,
          p_before_place: cursor.placeId,
          p_before_kind: cursor.kind,
        }
        : {}),
    });
    if (feedRes.error) return failWithRequestId("consumer-activity-list", "Couldn't load the feed. Try again.", feedRes.error.message);
    const rawRows = await withInstagramProof(admin, (feedRes.data ?? []) as ActivityRow[]);
    // Events written after the pool's time belong to the next refresh.
    const rows = rawRows.filter((row) =>
      !(user && hidden.has(row.consumer_id)) && !(Date.parse(row.created_at) > asOfMs)
    );
    const events = rows.flatMap((row) => {
      const [e] = user ? feedEvents([row], user.id, canSee) : anonymousFeedEvents([row]);
      return e ? [{ row, e }] : [];
    });
    const cardsRes = await readCards(admin, [...new Set(events.map(({ e }) => e.placeId))]);
    if (!cardsRes.ok) return failWithRequestId("consumer-activity-list", "Couldn't load the feed. Try again.", cardsRes.error);
    for (const { row, e } of events) {
      const place = cardsRes.cards.get(e.placeId);
      if (!place) continue;
      const km = hasPoint ? haversineKm(lat!, lng!, finiteOrNull(place.lat), finiteOrNull(place.lng)) : NaN;
      const distanceKm = Number.isFinite(km) ? km : null;
      if (city != null && (distanceKm == null || distanceKm > city)) continue;
      const ageHours = (asOfMs - Date.parse(row.created_at)) / 3_600_000;
      pool.push({ ...e, distanceKm: city != null ? null : distanceKm, place, ageHours: Number.isFinite(ageHours) ? ageHours : 0 });
      if (pool.length === social.latestEvents) break;
    }
    if (rawRows.length < SCAN_ROWS) break;
    const last = rawRows[rawRows.length - 1];
    cursor = { at: last.created_at, consumerId: last.consumer_id, placeId: last.place_id ?? "", kind: last.kind };
  }

  // A city and no point read newest first; a point ranks (MESITA-6938).
  const ordered = city == null && hasPoint
    ? rankPool(pool, (it) => socialScore(it.ageHours, it.distanceKm, social, true))
    : pool;
  const page = ordered.slice(delivered, delivered + PAGE_ITEMS).map(({ ageHours: _age, ...it }) => it);
  const n = delivered + page.length;
  return json({
    ok: true,
    viewer,
    items: page,
    next: n < ordered.length && page.length > 0
      ? await sealCursor(serviceKey, {
        at: asOf,
        consumerId: "",
        placeId: "",
        kind: RANKED_CURSOR_KIND,
        n,
        ...who,
      } satisfies FeedCursor)
      : null,
  });
}
