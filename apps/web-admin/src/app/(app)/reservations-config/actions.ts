"use server";

// Server actions for Reservations Config. Thin wrappers over the admin-*
// Edge Functions via the Result-style efInvoke (never throws).
//
// Backed by the `reservations` section of admin-config-get /
// admin-config-update, which read and write the reservations_config jsonb
// on the public.app_config singleton. The read also carries the
// needs-attention feed, which Logs renders (MESITA-4293). No client ever
// touches the DB.
//
// No Playground: testing happens from the consumer app with test mode ON.

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import { coerceConfig, type NeedsAttentionRow, type ReservationsConfig } from "./catalog";

type GetReservationsConfigResult = ActionResult<{
  config: ReservationsConfig;
  updatedAt: string | null;
  needsAttention: NeedsAttentionRow[];
  needsAttentionError: string | null;
  needsAttentionMore: boolean;
  /** The most rows the server lists; null from a server that does not say. */
  needsAttentionCap: number | null;
  /** The rules the code holds (MESITA-7327); null from an older server. */
  rules: ReservationRules | null;
}>;

export type ReservationRules = {
  max_party_size: number;
  horizon_months: number;
  no_reservations_before_minute: number;
  last_table_minutes: number;
};

function readRules(v: unknown): ReservationRules | null {
  const r = v as Record<string, unknown> | null;
  const keys = ["max_party_size", "horizon_months", "no_reservations_before_minute", "last_table_minutes"] as const;
  if (!r || typeof r !== "object" || keys.some((k) => typeof r[k] !== "number")) return null;
  return r as ReservationRules;
}

export async function getReservationsConfig(): Promise<GetReservationsConfigResult> {
  const r = await efInvoke<{
    config: unknown;
    updatedAt: string | null;
    needs_attention?: NeedsAttentionRow[];
    needs_attention_error?: string | null;
    needs_attention_more?: boolean;
    needs_attention_cap?: unknown;
    rules?: unknown;
  }>(
    "admin-config-get",
    { section: "reservations" },
  );
  if (!r.ok) return { ok: false, error: r.error };
  return {
    ok: true,
    config: coerceConfig(r.data.config),
    updatedAt: r.data.updatedAt ?? null,
    needsAttention: Array.isArray(r.data.needs_attention) ? r.data.needs_attention : [],
    needsAttentionError: typeof r.data.needs_attention_error === "string" ? r.data.needs_attention_error : null,
    needsAttentionMore: r.data.needs_attention_more === true,
    needsAttentionCap: typeof r.data.needs_attention_cap === "number" && r.data.needs_attention_cap > 0
      ? r.data.needs_attention_cap
      : null,
    rules: readRules(r.data.rules),
  };
}

type UpdateReservationsConfigResult = ActionResult<{
  config: ReservationsConfig;
  updatedAt: string | null;
}>;

/** The stamp is the whole app_config row's, so a save of any other settings
 *  page moves it. When the server refuses it but this section still reads as
 *  `loaded`, nobody touched it: the save goes once more on the fresh stamp
 *  (the money-config.ts pattern), so a stop is never held back by a save on
 *  another page.
 *  `expectedUpdatedAt` is the `updatedAt` the page loaded (or its last save
 *  answered). The server refuses a save without it, or with one someone saved
 *  past, with 409 "reload" and writes nothing (MESITA-5979). */
export async function updateReservationsConfig(
  config: ReservationsConfig,
  expectedUpdatedAt: string | null,
  loaded: ReservationsConfig,
): Promise<UpdateReservationsConfigResult> {
  const send = (stamp: string | null) =>
    efInvoke<{ config: unknown; updatedAt: string | null }>("admin-config-update", {
      section: "reservations",
      config,
      expectedUpdatedAt: stamp,
    });
  let r = await send(expectedUpdatedAt);
  if (!r.ok && (r.status === 409 || r.code === "config_conflict")) {
    const fresh = await getReservationsConfig();
    if (fresh.ok && JSON.stringify(fresh.config) === JSON.stringify(loaded)) r = await send(fresh.updatedAt);
  }
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, config: coerceConfig(r.data.config), updatedAt: r.data.updatedAt ?? null };
}

// ─── Call cost (MESITA-4043) ───────────────────────────────────────────────

type CallCost = {
  days: number;
  plan: string | null;
  /** USD → MXN (Frankfurter, ECB); null when the rate could not be read. */
  mxnPerUsd: number | null;
  truncated: boolean;
  calls: number;
  minutes: number;
  credits: number;
  creditsPerMinute: number | null;
  avgCallSeconds: number | null;
  usdPerCredit: number | null;
  usdPerMinute: number | null;
  priceSource: "invoice" | "list" | null;
  /** This period's ElevenLabs credits not yet used; null when unknown, absent
   *  from a server older than this field (MESITA-6303). */
  creditsLeft?: number | null;
};

/** What a minute of a reservation call costs on ElevenLabs, from the
 *  agents' real calls of the last `days` (admin-call-cost-get). */
export async function getCallCost(days = 30): Promise<ActionResult<{ cost: CallCost }>> {
  const r = await efInvoke<CallCost>("admin-call-cost-get", { days });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, cost: r.data };
}
