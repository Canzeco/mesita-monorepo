// admin-pricing-funnel's work (MESITA-6474, pricing plan step 12): the add
// and upgrade funnels counted by flow over the last 30 days, the upgrade
// flows stuck at the claim, and the platform webhook's error-coded events.
// Read-only: computed on every load from raw rows (Rules §2), never stored.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readPlaces } from "../_shared/places/place-read.ts";

export const WINDOW_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/** PostgREST answers at most max_rows (1000) per read. */
const PAGE = 1000;
/** Past this many funnel rows the counts are a floor (`capped`). */
const READ_CAP = 50_000;
/** The most stuck flows and failed events listed (newest first). */
export const LIST_LIMIT = 100;

export const ADD_STEPS = ["add_started", "tier_shown", "checkout_started", "add_paid", "place_added", "add_abandoned"] as const;
export const UPGRADE_STEPS = ["upgrade_started", "claim_started", "claim_verified", "checkout_started", "upgrade_paid"] as const;

type Funnel = "add" | "upgrade";
const STEPS: Record<Funnel, readonly string[]> = { add: ADD_STEPS, upgrade: UPGRADE_STEPS };

export type FunnelRow = {
  id: number;
  funnel: string;
  flow_id: string;
  user_id: string | null;
  place_id: string | null;
  step: string;
  created_at: string;
};

export type StuckFlow = {
  flow_id: string;
  place_id: string | null;
  place_name: string | null;
  user_id: string | null;
  upgrade_started_at: string;
  claim_started_at: string;
};

export type FunnelCounts = {
  /** Flows started in the window. */
  flows: number;
  /** How many of those flows reached each step (one row per flow per step). */
  steps: Record<string, number>;
};

export type FailedEvent = {
  id: string;
  type: string;
  received_at: string;
  error_code: string;
  /** The ids behind the code (JSON in error_detail), or null when unreadable. */
  detail: Record<string, unknown> | null;
  /** The premier_subscriptions row to resync, when the detail names one. */
  row_id: string | null;
};

/**
 * Counts each funnel by flow. A flow counts when its first step
 * (add_started, upgrade_started) is in the rows, which are the window's: a
 * flow started before the window is left out, its later steps too. Pure.
 */
export function countFunnels(rows: FunnelRow[]): { add: FunnelCounts; upgrade: FunnelCounts; stuck: StuckFlow[] } {
  const byFlow = new Map<string, Map<string, FunnelRow>>();
  for (const r of rows) {
    if (r.funnel !== "add" && r.funnel !== "upgrade") continue;
    const key = `${r.funnel}:${r.flow_id}`;
    let steps = byFlow.get(key);
    if (!steps) byFlow.set(key, (steps = new Map()));
    steps.set(r.step, r);
  }
  const empty = (f: Funnel): FunnelCounts => ({ flows: 0, steps: Object.fromEntries(STEPS[f].map((s) => [s, 0])) });
  const out = { add: empty("add"), upgrade: empty("upgrade") };
  const stuck: StuckFlow[] = [];
  for (const [key, steps] of byFlow) {
    const funnel = key.slice(0, key.indexOf(":")) as Funnel;
    const first = STEPS[funnel][0];
    const start = steps.get(first);
    if (!start) continue;
    const c = out[funnel];
    c.flows += 1;
    for (const s of STEPS[funnel]) if (steps.has(s)) c.steps[s] += 1;
    const claim = steps.get("claim_started");
    if (funnel === "upgrade" && claim && !steps.has("claim_verified")) {
      stuck.push({
        flow_id: start.flow_id,
        place_id: claim.place_id ?? start.place_id,
        place_name: null,
        user_id: start.user_id,
        upgrade_started_at: start.created_at,
        claim_started_at: claim.created_at,
      });
    }
  }
  // Longest waiting first.
  stuck.sort((a, b) => a.claim_started_at.localeCompare(b.claim_started_at));
  return { ...out, stuck };
}

/** error_detail is ids as JSON text; anything else reads as null. Pure. */
export function readDetail(raw: string | null): { detail: Record<string, unknown> | null; row_id: string | null } {
  if (!raw) return { detail: null, row_id: null };
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return { detail: null, row_id: null };
    const rowId = typeof v.row_id === "string" ? v.row_id : null;
    return { detail: v as Record<string, unknown>, row_id: rowId };
  } catch {
    return { detail: null, row_id: null };
  }
}

async function readFunnelRows(admin: SupabaseClient, since: string): Promise<{ rows: FunnelRow[]; capped: boolean }> {
  const rows: FunnelRow[] = [];
  let after = 0;
  for (;;) {
    const { data, error } = await admin
      .from("funnel_events")
      .select("id, funnel, flow_id, user_id, place_id, step, created_at")
      .gte("created_at", since)
      .gt("id", after)
      .order("id", { ascending: true })
      .limit(PAGE);
    if (error) throw new Error(`funnel_events read: ${error.message}`);
    const page = (data ?? []) as FunnelRow[];
    rows.push(...page);
    if (page.length < PAGE) return { rows, capped: false };
    if (rows.length >= READ_CAP) return { rows, capped: true };
    after = page[page.length - 1].id;
  }
}

async function placeNames(admin: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (ids.length === 0) return names;
  const { data, error } = await readPlaces(admin, "id, name").in("id", ids);
  // Names are a convenience: a failed read leaves the ids.
  if (error) {
    console.error("[admin-pricing-funnel] place names", JSON.stringify({ error: error.message }));
    return names;
  }
  for (const p of (data ?? []) as Array<{ id: string; name: string | null }>) if (p.name) names.set(p.id, p.name);
  return names;
}

async function readFailedEvents(admin: SupabaseClient, since: string): Promise<{ events: FailedEvent[]; total: number }> {
  const { data, error, count } = await admin
    .from("stripe_platform_events")
    .select("id, type, received_at, error_code, error_detail", { count: "exact" })
    .not("error_code", "is", null)
    .gte("received_at", since)
    .order("received_at", { ascending: false })
    .limit(LIST_LIMIT);
  if (error) throw new Error(`stripe_platform_events read: ${error.message}`);
  const events = ((data ?? []) as Array<{ id: string; type: string; received_at: string; error_code: string; error_detail: string | null }>).map((e) => {
    const { detail, row_id } = readDetail(e.error_detail);
    return { id: e.id, type: e.type, received_at: e.received_at, error_code: e.error_code, detail, row_id };
  });
  return { events, total: count ?? events.length };
}

/** The whole answer. Each half fails alone: a failed half answers null. */
export async function pricingFunnel(admin: SupabaseClient, nowMs: number = Date.now()) {
  const since = new Date(nowMs - WINDOW_DAYS * DAY_MS).toISOString();

  let funnels: {
    add: FunnelCounts;
    upgrade: FunnelCounts;
    stuck: StuckFlow[];
    stuck_total: number;
    capped: boolean;
  } | null = null;
  try {
    const { rows, capped } = await readFunnelRows(admin, since);
    const counted = countFunnels(rows);
    const stuck = counted.stuck.slice(0, LIST_LIMIT);
    const names = await placeNames(admin, [...new Set(stuck.map((s) => s.place_id).filter((id): id is string => !!id))]);
    for (const s of stuck) s.place_name = s.place_id ? names.get(s.place_id) ?? null : null;
    funnels = { add: counted.add, upgrade: counted.upgrade, stuck, stuck_total: counted.stuck.length, capped };
  } catch (err) {
    console.error("[admin-pricing-funnel] funnels", JSON.stringify({ error: String(err) }));
  }

  let webhook: { events: FailedEvent[]; total: number } | null = null;
  try {
    webhook = await readFailedEvents(admin, since);
  } catch (err) {
    console.error("[admin-pricing-funnel] webhook", JSON.stringify({ error: String(err) }));
  }

  return { window_days: WINDOW_DAYS, since, funnels, failed_events: webhook };
}
