// admin-call-cost-get · what a reservation-call minute costs (MESITA-5448):
// the agents' ElevenLabs conversations and plan, priced in USD and pesos.

import { json } from "../core/http.ts";
import { type CallRow, callCost } from "./call-cost-math.ts";
import { fxStore, usdRate } from "../business/fx.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

async function mxnPerUsd(admin: SupabaseClient): Promise<number | null> {
  const fx = await usdRate(fxStore(admin), "MXN");
  return fx.ok ? Number(fx.rate) : null;
}

const EL = "https://api.elevenlabs.io";
const PAGE = 100;
const MAX_PAGES = 10;

async function elGet(key: string, path: string): Promise<{ ok: true; body: unknown } | { ok: false; error: string }> {
  try {
    const res = await fetch(`${EL}${path}`, {
      headers: { "xi-api-key": key, Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    if (!res.ok) return { ok: false, error: `${res.status} ${text.slice(0, 200)}` };
    return { ok: true, body: text ? JSON.parse(text) : null };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "request failed" };
  }
}

type Conv = { cost?: unknown; call_duration_secs?: unknown };

async function agentCalls(key: string, agentId: string, sinceUnix: number) {
  const rows: CallRow[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const qs = new URLSearchParams({
      agent_id: agentId,
      page_size: String(PAGE),
      call_start_after_unix: String(sinceUnix),
    });
    if (cursor) qs.set("cursor", cursor);
    const r = await elGet(key, `/v1/convai/conversations?${qs}`);
    if (!r.ok) return { ok: false as const, error: r.error };
    const body = r.body as { conversations?: Conv[]; has_more?: boolean; next_cursor?: string | null } | null;
    for (const c of body?.conversations ?? []) {
      rows.push({ cost: Number(c.cost ?? NaN), seconds: Number(c.call_duration_secs ?? 0) });
    }
    if (!body?.has_more || !body.next_cursor) return { ok: true as const, rows, truncated: false };
    cursor = body.next_cursor;
  }
  return { ok: true as const, rows, truncated: true };
}

/** The average cost of a reservation-call minute over the last `days`. */
export async function readCallCost(admin: SupabaseClient, key: string, days: number): Promise<Response> {
  const sinceUnix = Math.floor(Date.now() / 1000) - days * 86_400;

  const { data: settings, error: settingsError } = await admin
    .from("app_config")
    .select("agents_config")
    .eq("id", 1)
    .maybeSingle();
  if (settingsError) return json({ ok: false, error: `agents_config: ${settingsError.message}` }, 500);
  const agents = ((settings?.agents_config as { agents?: Record<string, { id?: unknown }> } | null)?.agents) ?? {};
  const agentIds = [...new Set(
    Object.values(agents).map((a) => (typeof a?.id === "string" ? a.id.trim() : "")).filter(Boolean),
  )];
  if (agentIds.length === 0) return json({ ok: false, error: "No reservation agents in agents_config" }, 500);

  const [lists, sub, fx] = await Promise.all([
    Promise.all(agentIds.map((id) => agentCalls(key, id, sinceUnix))),
    elGet(key, "/v1/user/subscription"),
    mxnPerUsd(admin),
  ]);
  const failed = lists.find((l) => !l.ok);
  if (failed && !failed.ok) return json({ ok: false, error: `ElevenLabs conversations: ${failed.error}` }, 502);
  const rows = lists.flatMap((l) => (l.ok ? l.rows : []));

  const s = (sub.ok ? sub.body : null) as {
    tier?: unknown;
    character_limit?: unknown;
    character_count?: unknown;
    next_invoice?: { amount_due_cents?: unknown } | null;
  } | null;
  const tier = typeof s?.tier === "string" ? s.tier : null;
  const creditLimit = typeof s?.character_limit === "number" ? s.character_limit : null;
  const creditsUsed = typeof s?.character_count === "number" ? s.character_count : null;
  // What is left of this period's credits (MESITA-6303): with auto top-up
  // off, ElevenLabs stops the calls here, so it bounds the bill.
  const creditsLeft = creditLimit != null && creditsUsed != null ? Math.max(0, creditLimit - creditsUsed) : null;
  const cents = s?.next_invoice?.amount_due_cents;
  const invoiceUsd = typeof cents === "number" ? cents / 100 : null;

  return json({
    ok: true,
    days,
    plan: tier,
    mxnPerUsd: fx,
    creditsLeft,
    truncated: lists.some((l) => l.ok && l.truncated),
    ...callCost(rows, { tier, creditLimit, invoiceUsd }),
  });
}
