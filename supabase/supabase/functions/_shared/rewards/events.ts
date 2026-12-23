// Business › Activity › Rewards (MESITA-7750): what happened on a place's
// visits cards, newest first, a page at a time. One row per event: a guest
// joined, a visit counted, a reward given. A card that fills is its visit's
// own row ("10 of 10"), and leaving is not listed. Rewards alone: a bill is
// never read here, since paying never stamps a card.
//
// A guest is a first name and one initial, what the card's sign-up promises.
// Who scanned is not known: scanner_id is a browser's random number.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readGuestNames } from "./guests.ts";
import { memberName } from "./rewards.ts";

export const EVENTS_PAGE = 50;
const KINDS = { joined: "joined", visit: "visit", redeemed: "given" } as const;
type StoredKind = keyof typeof KINDS;

type EventRow = { id: number; membership_id: string; consumer_id: string; kind: StoredKind; cycle: number; visits: number; created_at: string };

/** The cursor a client sends back: the last row's id, or null. Pure. */
export function readEventsBefore(v: unknown): { before: number | null } | { error: string } {
  if (v == null) return { before: null };
  return Number.isSafeInteger(v) && (v as number) > 0 ? { before: v as number } : { error: "before must be the last row's id" };
}

export async function listRewardEvents(admin: SupabaseClient, placeId: string, opts: { since: Date | null; before: number | null }) {
  const kinds = Object.keys(KINDS);
  const since = opts.since?.toISOString() ?? null;
  let page = admin.from("reward_events").select("id, membership_id, consumer_id, kind, cycle, visits, created_at")
    .eq("place_id", placeId).in("kind", kinds);
  if (since) page = page.gte("created_at", since);
  if (opts.before !== null) page = page.lt("id", opts.before);
  // The count rides on the first page only.
  let all = admin.from("reward_events").select("id", { count: "exact", head: true }).eq("place_id", placeId).in("kind", kinds);
  if (since) all = all.gte("created_at", since);
  const [read, counted] = await Promise.all([
    page.order("id", { ascending: false }).limit(EVENTS_PAGE + 1),
    opts.before === null ? all : null,
  ]);
  if (read.error) throw new Error(`reward_events_read: ${read.error.message}`);
  if (counted?.error) throw new Error(`reward_events_count: ${counted.error.message}`);

  const found = (read.data ?? []) as EventRow[];
  const rows = found.slice(0, EVENTS_PAGE);
  const [names, target] = await Promise.all([
    readGuestNames(admin, [...new Set(rows.map((r) => r.consumer_id))]),
    readTargets(admin, rows),
  ]);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      at: r.created_at,
      name: memberName(names.get(r.consumer_id)?.first_name, names.get(r.consumer_id)?.last_name),
      event: KINDS[r.kind],
      visits: r.visits,
      visits_to_fill: target(r),
    })),
    next: found.length > EVENTS_PAGE ? rows[rows.length - 1].id : null,
    total: counted ? counted.count ?? null : null,
  };
}

/** How many visits filled the card an event was on. The membership says it for
 *  the running cycle; a closed cycle's reward was given at its own number,
 *  which the owner may have changed since. */
async function readTargets(admin: SupabaseClient, rows: EventRow[]): Promise<(r: EventRow) => number> {
  const ids = [...new Set(rows.map((r) => r.membership_id))];
  if (!ids.length) return (r) => r.visits;
  const [cards, given] = await Promise.all([
    admin.from("reward_memberships").select("id, cycle, visits_to_fill").in("id", ids),
    admin.from("reward_events").select("membership_id, cycle, visits").eq("kind", "redeemed").in("membership_id", ids)
      .in("cycle", [...new Set(rows.map((r) => r.cycle))]),
  ]);
  if (cards.error) throw new Error(`reward_events_cards_read: ${cards.error.message}`);
  if (given.error) throw new Error(`reward_events_given_read: ${given.error.message}`);
  const target = new Map<string, number>();
  for (const c of (cards.data ?? []) as { id: string; cycle: number; visits_to_fill: number }[]) target.set(`${c.id}:${c.cycle}`, c.visits_to_fill);
  for (const g of (given.data ?? []) as { membership_id: string; cycle: number; visits: number }[]) target.set(`${g.membership_id}:${g.cycle}`, g.visits);
  return (r) => target.get(`${r.membership_id}:${r.cycle}`) ?? r.visits;
}
