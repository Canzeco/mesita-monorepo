// consumer-activity-list's feed (MESITA-5448): the viewer's standing,
// the ranking, the blocks, and the page walk over
// place_activity_feed with the place cards (readCards: guest-visible places only).
//
// THE CURSOR (MESITA-6190) is sealed (activity-cursor.ts) and names the last
// row the page held: (created_at, consumer_id, place_id, kind), the order of
// place_activity_feed, so events sharing a time are never skipped; and `n`, how
// many events the walk has delivered, where the next ranked page starts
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

/** The ranked feed orders the newest POOL_MAX events the viewer may see, then
 *  ends (MESITA-7448). It reads them POOL_SCAN_ROWS at a time, twice as many
 *  rows as it needs at most, since a hidden event leaves a gap. */
const POOL_MAX = 500;
const POOL_SCAN_ROWS = 200;
const POOL_MAX_SCANS = 5;
/** A ranked page's cursor carries this kind: it names a position, not a row. */
const RANKED_CURSOR_KIND = "ranked";
/** A city's circle, km: the bounds Home's city question takes. */
const CITY_RADIUS_MAX_KM = 200;

export type ActivityFeedBody = {
  lat?: number;
  lng?: number;
  /** A picked city's circle around lat/lng (MESITA-6938): only events at
   *  places inside it, no distance on the row. */
  radiusKm?: number;
  before?: unknown;
  place_id?: string;
  shown?: number;
};

type Ranked = FeedEvent & { distanceKm: number | null; place: Card };

/** How much a person counts (Pato, MESITA-7448: "relevance of user is simply
 *  using his number of followers on instagram"; MESITA-7452: a half of its
 *  own): 1 with no count, 1½ at Half User Relevance, up to 2. It never falls
 *  under 1, so a person with no count still ranks by distance and time.
 *  Exponent 0 is off. */
export function userRelevance(followers: unknown, half: number, exp: number): number {
  const n = typeof followers === "number" && Number.isFinite(followers) && followers > 0 ? followers : 0;
  if (n === 0 || exp === 0) return 1;
  return 1 + 1 / (1 + Math.pow(half / n, exp));
}

/** Relevance × Distance × Time (MESITA-6938, MESITA-7448). Distance and Time
 *  are one curve, 1 ÷ (1 + (x ÷ half)^exponent): ½ at the half, off at
 *  exponent 0. Distance counts only at a point. */
export function socialScore(
  event: { ageHours: number; distanceKm: number | null; followers: unknown },
  social: Omit<SocialConfig, "batch">,
  hasPoint: boolean,
): number {
  const time = social.feedTimeExp === 0 ? 1 : proximityFromDistance(Math.max(0, event.ageHours), social.feedHalfLifeHours, social.feedTimeExp);
  const score = time * userRelevance(event.followers, social.feedHalfFollowers, social.feedRelevanceExp);
  if (!hasPoint || social.feedDistanceExp === 0) return score;
  return event.distanceKm == null ? 0 : score * proximityFromDistance(event.distanceKm, social.feedHalfKm, social.feedDistanceExp);
}

/** The last row a read of the SQL held. */
type RowCursor = Pick<FeedCursor, "at" | "consumerId" | "placeId" | "kind">;

/** One read of place_activity_feed: `limit` raw rows after `cursor`, at one
 *  place or (null) at all of them. The rows still carry identities, blocked
 *  members included: the caller drops those and shapes the rest with
 *  `rowToEvent` before anything leaves. */
async function readFeedPage(
  admin: SupabaseClient,
  { limit, placeId, cursor }: { limit: number; placeId: string | null; cursor: RowCursor | null },
): Promise<{ ok: true; rows: ActivityRow[] } | { ok: false; error: string }> {
  const { data, error } = await admin.rpc("place_activity_feed", {
    p_limit: limit,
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
  if (error) return { ok: false, error: error.message };
  return { ok: true, rows: (data ?? []) as ActivityRow[] };
}

/** One row as this viewer may see it: signed out (`user` null), nobody is
 *  named. Undefined for a row with no place or an unknown verb. */
function rowToEvent(row: ActivityRow, user: AuthedUser | null): FeedEvent | undefined {
  return (user ? feedEvents([row], user.id) : anonymousFeedEvents([row]))[0];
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
  const seen = user ? await readViewer(admin, user.id) : { ok: true as const, blocked: null };
  if (!seen.ok) return failWithRequestId("consumer-activity-list", "Couldn't load the feed. Try again.", seen.error);
  // A private member sees nobody (MESITA-4854); the app says why.
  if (seen.blocked) return json({ ok: true, viewer, items: [], next: null, blocked: seen.blocked });
  const who = { viewer: user?.id ?? "anonymous", scope: placeId ?? "" };
  const opened = before == null ? null : await openCursor(serviceKey, before, who);
  // A member's cursor is always one this server sealed. A signed-out visitor
  // may still hold the word "more" from before the sealed cursor: that walk
  // pages by the count they hold.
  if (before != null && opened == null && user) return json({ ok: false, error: "before is not a cursor" }, 400);
  const shown = typeof body.shown === "number" && Number.isFinite(body.shown) ? Math.max(0, Math.floor(body.shown)) : 0;
  const delivered = opened ? opened.n : user ? 0 : shown;
  const social = placeId ? null : (await loadDiscoveryConfig(admin)).social;
  // Blocks work both ways, and a failed read is a failed feed (MESITA-6190).
  let hidden = new Set<string>();
  if (user) {
    const blocks = await readBlockedMembers(admin, user.id);
    if (!blocks.ok) return json({ ok: false, error: blocks.error }, 500);
    hidden = blocks.hidden;
  }

  if (social) {
    return await rankedFeed(
      { admin, user, serviceKey, hidden, viewer, who },
      { body, lat, lng, hasPoint, opened, delivered, social },
    );
  }

  const items: Array<FeedEvent & { distanceKm: number | null; place: Card }> = [];
  let cursor: RowCursor | null = opened;
  // Signed out with only a count (MESITA-4750): the events already held are skipped.
  let skip = user || opened ? 0 : shown;
  const next = (row: RowCursor, n: number) =>
    sealCursor(serviceKey, { ...row, n, ...who } satisfies FeedCursor);
  for (let scan = 0; scan < MAX_SCANS; scan++) {
    const feedRes = await readFeedPage(admin, { limit: SCAN_ROWS, placeId, cursor });
    if (!feedRes.ok) return failWithRequestId("consumer-activity-list", "Couldn't load the feed. Try again.", feedRes.error);
    // MESITA-5296: Verified or Not verified beside each shown handle.
    const rawRows = await withInstagramProof(admin, feedRes.rows);
    const rows = user ? rawRows.filter((row) => !hidden.has(row.consumer_id)) : rawRows;
    // One event per row, in the SQL's order.
    const events = rows.flatMap((row) => {
      const e = rowToEvent(row, user);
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
      if (items.length === PAGE_ITEMS) {
        return json({
          ok: true,
          viewer,
          items,
          next: await next(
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

/** Home › Social, ranked (MESITA-6938, MESITA-7448). The pool is the newest
 *  POOL_MAX events the viewer may see as of `asOf`, always ordered by
 *  `socialScore`: with no radius at a point, without distance in a city's
 *  circle (whose rows carry none) and with no point. A page is `batch` events,
 *  a slice of that order: the sealed cursor holds the pool's time and how many
 *  events were delivered, so an event newer than the first read waits for the
 *  next refresh. Only a save in Admin between two pages can shift the order. */
async function rankedFeed(
  ctx: {
    admin: SupabaseClient;
    user: AuthedUser | null;
    serviceKey: string;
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
  const { admin, user, serviceKey, hidden, viewer, who } = ctx;
  const { body, lat, lng, hasPoint, opened, delivered, social } = input;
  const radius = finiteOrNull(body.radiusKm);
  const city = hasPoint && radius != null && radius > 0 ? Math.min(radius, CITY_RADIUS_MAX_KM) : null;
  const asOf = opened?.at ?? new Date().toISOString();
  const asOfMs = Date.parse(asOf);

  const pool: Array<{ row: ActivityRow; event: FeedEvent; distanceKm: number | null; place: Card; score: number }> = [];
  let cursor: RowCursor | null = null;
  for (let scan = 0; scan < POOL_MAX_SCANS && pool.length < POOL_MAX; scan++) {
    const feedRes = await readFeedPage(admin, { limit: POOL_SCAN_ROWS, placeId: null, cursor });
    if (!feedRes.ok) return failWithRequestId("consumer-activity-list", "Couldn't load the feed. Try again.", feedRes.error);
    const rawRows = feedRes.rows;
    // Events written after the pool's time belong to the next refresh.
    const rows = rawRows.filter((row) =>
      !(user && hidden.has(row.consumer_id)) && !(Date.parse(row.created_at) > asOfMs)
    );
    const events = rows.flatMap((row) => {
      const e = rowToEvent(row, user);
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
      // The count only ranks; no one else's is ever sent. A signed-out visitor sees
      // nobody's name, so for them it does not rank either.
      const followers = user ? row.instagram_followers_count : null;
      const score = socialScore(
        { ageHours: Number.isFinite(ageHours) ? ageHours : 0, distanceKm, followers },
        social,
        hasPoint && city == null,
      );
      pool.push({ row, event: e, distanceKm: city != null ? null : distanceKm, place, score });
      if (pool.length === POOL_MAX) break;
    }
    if (rawRows.length < POOL_SCAN_ROWS) break;
    const last = rawRows[rawRows.length - 1];
    cursor = { at: last.created_at, consumerId: last.consumer_id, placeId: last.place_id ?? "", kind: last.kind };
  }

  // Highest first; the sort is stable, so equal scores keep the newest first.
  const ordered = pool.sort((a, b) => b.score - a.score);
  const slice = ordered.slice(delivered, delivered + social.batch);
  // MESITA-5296: Verified or Not verified beside each shown handle.
  const proved = await withInstagramProof(admin, slice.map(({ row }) => row));
  const page = slice.map(({ event, distanceKm, place }, i): Ranked => ({
    ...(rowToEvent(proved[i], user) ?? event),
    distanceKm,
    place,
  }));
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
