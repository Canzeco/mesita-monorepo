// consumer-activity-list's feed (MESITA-5448): the viewer's standing,
// the latest-events cap, the blocks, and the page walk over
// place_activity_feed with the place cards read through the anon client.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { failWithRequestId, json } from "../core/http.ts";
import type { AuthedUser } from "../core/auth.ts";
import { haversineKm } from "../core/geo.ts";
import {
  type ActivityRow,
  anonymousFeedEvents,
  type FeedEvent,
  feedEvents,
  nearYou,
} from "./place-activity.ts";
import { type Card, readCards, readViewer, withInstagramProof } from "./place-activity-read.ts";
import { loadDiscoveryConfig, NO_SCREEN_RADIUS_KM } from "../discovery/discovery-config.ts";
import { finiteOrNull } from "../core/input.ts";

const PAGE_ITEMS = 20;
const SCAN_ROWS = 50;
const MAX_SCANS = 6;

export type ActivityFeedBody = { lat?: number; lng?: number; before?: string; place_id?: string; shown?: number };

/** One page of the Social feed, all places near the guest or one place's. */
export async function listActivityFeed(
  ctx: { admin: SupabaseClient; anon: SupabaseClient; user: AuthedUser | null },
  input: { body: ActivityFeedBody; before: string | null; placeId: string | null },
): Promise<Response> {
  const { admin, anon, user } = ctx;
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
  const shown = typeof body.shown === "number" && Number.isFinite(body.shown) ? Math.max(0, Math.floor(body.shown)) : 0;
  const latest = placeId ? Number.POSITIVE_INFINITY : (await loadDiscoveryConfig(admin)).social.latestEvents;
  const room = latest - shown;
  if (room <= 0) return json({ ok: true, viewer, items: [], next: null });
  const pageItems = Math.min(PAGE_ITEMS, room);
  const hidden = new Set<string>();
  if (user) {
    const blocks = await admin.from("social_blocks").select("blocked_id").eq("consumer_id", user.id);
    if (blocks.error) console.error("[consumer-activity-list] blocks", blocks.error.message);
    else for (const row of blocks.data ?? []) hidden.add((row as { blocked_id: string }).blocked_id);
  }

  const items: Array<FeedEvent & { distanceKm: number | null; place: Card }> = [];
  let cursor = before;
  // Signed out (MESITA-4750): the events already held are skipped by count.
  let skip = user ? 0 : shown;
  for (let scan = 0; scan < MAX_SCANS; scan++) {
    const feedRes = await admin.rpc("place_activity_feed", {
      p_limit: SCAN_ROWS,
      ...(cursor ? { p_before: cursor } : {}),
      ...(placeId ? { p_place_id: placeId } : {}),
    });
    if (feedRes.error) return failWithRequestId("consumer-activity-list", "Couldn't load the feed. Try again.", feedRes.error.message);
    // MESITA-5296: Verified or Not verified beside each shown handle.
    const rawRows = await withInstagramProof(admin, (feedRes.data ?? []) as ActivityRow[]);
    const rows = user ? rawRows.filter((row) => !hidden.has(row.consumer_id)) : rawRows;
    const events = user ? feedEvents(rows, user.id, canSee) : anonymousFeedEvents(rows);
    const cardsRes = await readCards(anon, [...new Set(events.map((e) => e.placeId))]);
    if (!cardsRes.ok) return failWithRequestId("consumer-activity-list", "Couldn't load the feed. Try again.", cardsRes.error);
    for (const e of events) {
      const place = cardsRes.cards.get(e.placeId);
      if (!place) continue;
      const km = hasPoint
        ? haversineKm(lat, lng, finiteOrNull(place.lat), finiteOrNull(place.lng))
        : Number.POSITIVE_INFINITY;
      const distanceKm = Number.isFinite(km) ? km : null;
      if (!placeId && !nearYou(distanceKm, NO_SCREEN_RADIUS_KM, hasPoint)) continue;
      if (skip > 0) {
        skip--;
        continue;
      }
      items.push({ ...e, distanceKm, place });
      if (items.length === pageItems) {
        // The latest-events cap ends the feed here (MESITA-4572). A member's
        // cursor is this event's time; a signed-out visitor's is the opaque
        // "more" (MESITA-4750), so no exact time leaves for them.
        const capped = pageItems === room;
        return json({ ok: true, viewer, items, next: capped ? null : user ? e.at : "more" });
      }
    }
    // Fewer rows than asked for: the feed ends here.
    if (rows.length < SCAN_ROWS) return json({ ok: true, viewer, items, next: null });
    cursor = rows[rows.length - 1].created_at;
  }
  return json({ ok: true, viewer, items, next: user ? cursor : null });
}
