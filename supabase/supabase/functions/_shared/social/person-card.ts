// consumer-person-get's person card (MESITA-5448): the member behind one
// feed event, the viewer's standing and blocks, their events and the first
// page of place cards read through the anon client.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { type ActivityKind, type ActivityRow, feedEvents, toPerson } from "./place-activity.ts";
import { readCards, readViewer, withInstagramProof } from "./place-activity-read.ts";
import { isBlockedBetween } from "./social-blocks.ts";

const HISTORY_ROWS = 200;
/** The most cards one read returns when it is paged. */
export const PAGE_MAX = 24;

export type PersonBody = {
  place_id?: string;
  kind?: string;
  at?: string;
  first?: number;
  fill?: unknown;
};

/** The first `first` distinct places of each verb, newest first. */
function firstPagePlaceIds(
  events: { placeId: string; kind: string }[],
  first: number,
): string[] {
  const byKind = new Map<string, Set<string>>();
  for (const e of events) {
    const seen = byKind.get(e.kind) ?? new Set<string>();
    if (seen.size < first) seen.add(e.placeId);
    byKind.set(e.kind, seen);
  }
  return [...new Set([...byKind.values()].flatMap((s) => [...s]))];
}

/** The member behind one feed event, and every one of their events. */
export async function readPersonCard(
  ctx: { admin: SupabaseClient; anon: SupabaseClient },
  input: { viewerId: string; placeId: string; kind: ActivityKind; at: string; first: unknown },
): Promise<Response> {
  const { admin, anon } = ctx;
  const { viewerId, placeId, ...body } = input;
  const [histRes, seen] = await Promise.all([
    admin.rpc("place_activity_history_by", {
      p_place_id: placeId,
      p_kind: body.kind,
      p_at: body.at,
      p_limit: HISTORY_ROWS,
    }),
    readViewer(admin, viewerId),
  ]);
  if (!seen.ok) return json({ ok: false, error: seen.error }, 500);
  // A private member sees nobody (MESITA-4854).
  if (seen.blocked) return json({ ok: true, person: null, items: [] });
  const canSee = seen.canSee;
  if (histRes.error) return json({ ok: false, error: `history: ${histRes.error.message}` }, 500);
  // MESITA-5296: Verified or Not verified beside the handle.
  const rows = await withInstagramProof(admin, (histRes.data ?? []) as ActivityRow[]);
  if (rows.length === 0) return json({ ok: true, person: null, items: [] });
  // Blocks work both ways, and a failed read is a failed card (MESITA-6190).
  const pair = await isBlockedBetween(admin, viewerId, rows[0].consumer_id);
  if (!pair.ok) return json({ ok: false, error: pair.error }, 500);
  if (pair.blocked) return json({ ok: true, person: null, items: [] });
  // One member, every row the same: the person comes from the first.
  const person = toPerson(rows[0], viewerId, canSee);
  const events = feedEvents(rows, viewerId, canSee);
  const first = Number.isInteger(body.first)
    ? Math.min(Math.max(body.first as number, 1), PAGE_MAX)
    : null;
  const cardsRes = await readCards(
    anon,
    first != null
      ? firstPagePlaceIds(events, first)
      : [...new Set(events.map((e) => e.placeId))],
  );
  if (!cardsRes.ok) return json({ ok: false, error: cardsRes.error }, 500);
  if (first != null) {
    const paged = events.map((e) => {
      const place = cardsRes.cards.get(e.placeId);
      return { placeId: e.placeId, kind: e.kind, at: e.at, ...(place ? { place } : {}) };
    });
    return json({ ok: true, person, items: paged });
  }
  const items = events.flatMap((e) => {
    const place = cardsRes.cards.get(e.placeId);
    return place ? [{ placeId: e.placeId, kind: e.kind, at: e.at, place }] : [];
  });
  return json({ ok: true, person, items });
}
