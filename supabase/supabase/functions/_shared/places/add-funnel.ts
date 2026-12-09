// The add-a-place funnel (MESITA-6390): one raw funnel_events row per step,
// written here by the Edge Function that runs the step, never by a client.
//
//   add_started       a flow is minted for one signed-in user
//   tier_shown        the pricing read answered the tiers of a paid add
//   checkout_started  consumer-place-create-start opened a Stripe Checkout
//   add_paid          the payment row moved to paid
//   place_added       a place was added (free create, Business Add and
//                     claim, or a paid row that reached created)
//   add_abandoned     the payment row expired unpaid
//
// funnel_step() (SQL) is the one writer: a replayed step writes nothing, a
// flow another user owns is refused (`not_yours`), and a later step of a flow
// nobody started is refused (`unknown_flow`). A refused or failed step never
// fails the add: the step lands on a fresh flow of the caller's own, or is
// logged and dropped. Rules §2: the counts are computed on load
// (addFunnelWeeks, read by admin-pricing-get), never stored.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readOutcome } from "../core/rpc-outcome.ts";
import { isUuid } from "./place-id.ts";

export const ADD_STEPS = [
  "add_started",
  "tier_shown",
  "checkout_started",
  "add_paid",
  "place_added",
  "add_abandoned",
] as const;
export type AddStep = (typeof ADD_STEPS)[number];

export type AddDoor = "consumer" | "business";

export type StepCode = "written" | "replayed" | "not_yours" | "unknown_flow" | "invalid" | "failed";

export type StepArgs = {
  flowId: string;
  userId: string;
  step: AddStep;
  placeId?: string | null;
  door: AddDoor;
};

/** One funnel_step call. Throws only on a transport or database error. */
export type FunnelWrite = (args: StepArgs) => Promise<StepCode>;

export function supabaseFunnel(admin: SupabaseClient): FunnelWrite {
  return async (a) => {
    const { data, error } = await admin.rpc("funnel_step", {
      p_funnel: "add",
      p_flow_id: a.flowId,
      p_user_id: a.userId,
      p_step: a.step,
      p_place_id: a.placeId ?? null,
      p_door: a.door,
    });
    if (error) throw new Error(`funnel_step: ${error.message}`);
    return readOutcome(data).code as StepCode;
  };
}

/** The door a flow was started at (its add_started row), for the steps a
 *  payment row's moves write later (MESITA-6478: a Business › Add and claim
 *  payment's add_paid / place_added / add_abandoned stay on door business).
 *  Unknown or unreadable: consumer. Never throws. */
export async function flowDoor(admin: SupabaseClient, flowId: string): Promise<AddDoor> {
  try {
    const { data } = await admin
      .from("funnel_events")
      .select("door")
      .eq("funnel", "add")
      .eq("flow_id", flowId)
      .eq("step", "add_started")
      .maybeSingle();
    return (data as { door?: unknown } | null)?.door === "business" ? "business" : "consumer";
  } catch {
    return "consumer";
  }
}

/** A flow_id a client sent: a uuid, else null. Pure. */
export function parseFlowId(raw: unknown): string | null {
  return isUuid(raw) ? raw.toLowerCase() : null;
}

/** Best effort: a failed write is logged and never fails the add. */
export async function recordStep(write: FunnelWrite, args: StepArgs): Promise<StepCode> {
  try {
    const code = await write(args);
    if (code !== "written" && code !== "replayed") {
      console.log(`[add-funnel] ${args.step} refused`, JSON.stringify({ flow_id: args.flowId, user_id: args.userId, code }));
    }
    return code;
  } catch (err) {
    console.error(`[add-funnel] ${args.step} failed`, JSON.stringify({ flow_id: args.flowId, error: String(err) }));
    return "failed";
  }
}

const accepted = (code: StepCode) => code === "written" || code === "replayed";

/** Write `steps` (in order) on the flow the client sent when it is the
 *  caller's own; otherwise mint a new flow (add_started first) and write them
 *  there. Answers the flow the steps landed on, or null when even a fresh
 *  flow could not be written. Never throws. */
export async function stepsOnFlow(
  write: FunnelWrite,
  input: { sentFlowId: unknown; userId: string; door: AddDoor; placeId?: string | null; steps: AddStep[]; mint?: () => string },
): Promise<string | null> {
  const { userId, door, placeId, steps } = input;
  const sent = parseFlowId(input.sentFlowId);
  if (sent && steps.length > 0) {
    const first = await recordStep(write, { flowId: sent, userId, door, placeId, step: steps[0] });
    if (accepted(first)) {
      for (const step of steps.slice(1)) await recordStep(write, { flowId: sent, userId, door, placeId, step });
      return sent;
    }
    if (first === "failed") return null;
  }
  const flowId = (input.mint ?? (() => crypto.randomUUID()))();
  const started = await recordStep(write, { flowId, userId, door, placeId, step: "add_started" });
  if (!accepted(started)) return null;
  for (const step of steps) {
    if (step !== "add_started") await recordStep(write, { flowId, userId, door, placeId, step });
  }
  return flowId;
}

/** A place was added at a free door (consumer-place-create,
 *  business-place-create): place_added on the caller's own flow, or on a
 *  fresh one (add_started + place_added). Never throws. */
export async function placeAdded(
  admin: SupabaseClient,
  input: { userId: string; door: AddDoor; place: unknown; sentFlowId: unknown },
): Promise<void> {
  const id = (input.place as { id?: unknown } | null)?.id;
  await stepsOnFlow(supabaseFunnel(admin), {
    sentFlowId: input.sentFlowId,
    userId: input.userId,
    door: input.door,
    placeId: typeof id === "string" ? id : null,
    steps: ["place_added"],
  });
}

// ── The weekly count (Admin › Pricing) ─────────────────────────────────────

export const ADD_FUNNEL_WEEKS = 8;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** The read's ceiling: past it the counts are a floor and say so. */
export const ADD_FUNNEL_READ_CAP = 50_000;
const ADD_FUNNEL_PAGE = 1000;

export type AddFunnelWeek = {
  /** Monday 00:00 UTC that starts the week. */
  week_start: string;
  steps: Record<AddStep, number>;
  /** place_added by door. */
  added: Record<AddDoor, number>;
};

export type AddFunnel = { weeks: AddFunnelWeek[]; capped: boolean };

/** Monday 00:00 UTC of the week holding `ms`. Pure. */
export function weekStartMs(ms: number): number {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
}

const zeroSteps = (): Record<AddStep, number> =>
  Object.fromEntries(ADD_STEPS.map((s) => [s, 0])) as Record<AddStep, number>;

/** The last `weeks` weeks (the current one first) from raw rows. Pure. */
export function countAddFunnel(
  rows: Array<{ step: string; door: string | null; created_at: string }>,
  nowMs: number,
  weeks = ADD_FUNNEL_WEEKS,
): AddFunnelWeek[] {
  const first = weekStartMs(nowMs);
  const out: AddFunnelWeek[] = Array.from({ length: weeks }, (_, i) => ({
    week_start: new Date(first - i * WEEK_MS).toISOString(),
    steps: zeroSteps(),
    added: { consumer: 0, business: 0 },
  }));
  for (const r of rows) {
    const t = Date.parse(r.created_at);
    if (!Number.isFinite(t)) continue;
    const i = Math.round((first - weekStartMs(t)) / WEEK_MS);
    if (i < 0 || i >= weeks) continue;
    if (!(ADD_STEPS as readonly string[]).includes(r.step)) continue;
    out[i].steps[r.step as AddStep] += 1;
    if (r.step === "place_added" && (r.door === "consumer" || r.door === "business")) out[i].added[r.door] += 1;
  }
  return out;
}

/** Every add step of the last ADD_FUNNEL_WEEKS weeks, counted on this read. */
export async function addFunnelWeeks(admin: SupabaseClient, nowMs: number = Date.now()): Promise<AddFunnel> {
  const since = new Date(weekStartMs(nowMs) - (ADD_FUNNEL_WEEKS - 1) * WEEK_MS).toISOString();
  const rows: Array<{ step: string; door: string | null; created_at: string }> = [];
  // PostgREST answers at most max_rows (1000) per read: page by id until a
  // short page, so a full page is never taken for everything.
  let after = 0;
  for (;;) {
    const { data, error } = await admin
      .from("funnel_events")
      .select("id, step, door, created_at")
      .eq("funnel", "add")
      .gte("created_at", since)
      .gt("id", after)
      .order("id", { ascending: true })
      .limit(ADD_FUNNEL_PAGE);
    if (error) throw new Error(`funnel_events read: ${error.message}`);
    const page = (data ?? []) as Array<{ id: number; step: string; door: string | null; created_at: string }>;
    rows.push(...page);
    if (page.length < ADD_FUNNEL_PAGE) return { weeks: countAddFunnel(rows, nowMs), capped: false };
    if (rows.length >= ADD_FUNNEL_READ_CAP) return { weeks: countAddFunnel(rows, nowMs), capped: true };
    after = page[page.length - 1].id;
  }
}
