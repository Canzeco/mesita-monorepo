// PREMIER ON THE WEB, NO SIGN-IN (MESITA-6904, Pato 2026-12-14): a place's
// Upgrade page reads what the server sells and opens Stripe Checkout through
// its two anonymous doors, consumer-premier-anonymous-get and
// consumer-premier-anonymous-start, sent with the publishable key; no session
// is kept. The server prices everything; the web never sends an amount, a
// tier or a kind.

import type { SupabaseClient } from "@supabase/supabase-js";

import type { CodeAnswer } from "./add-place";
import { invokeAddEF } from "./_invoke";

type Sentence = { en: string | null; es: string | null };

const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

const sentenceOf = (v: unknown): Sentence | null => {
  if (!v || typeof v !== "object") return null;
  const m = v as Record<string, unknown>;
  return { en: str(m.en), es: str(m.es) };
};

/** The year of Premier as the server would sell it now. */
export type PremierPack = {
  priceCents: number;
  available: boolean;
  /** Why not, in the server's word (owner_only, in_progress, cap_reached…). */
  code: string | null;
  /** What buying does to a place that already has Premier, in English. */
  notice: string | null;
  /** The plan's end after buying, when the server says it. */
  endsAt: string | null;
};

/** What became of a Checkout this browser came back from. */
export type PremierPurchase = {
  status: "open" | "expired" | "paid" | "granted" | "refunded" | "refund_needed" | "disputed";
  endsAt: string | null;
};

export type PremierView = {
  /** 0 Free, 1 Premier (2: old Max days). */
  level: number;
  /** Somebody owns the place: only they buy, in Mesita Business. */
  claimed: boolean;
  /** The running plan's end, carried through days queued right behind it. */
  until: string | null;
  pack: PremierPack | null;
  noRefund: Sentence | null;
  codesOn: boolean;
  /** Only with `sessionId`: null when that Checkout is not this place's. */
  purchase?: PremierPurchase | null;
};

const STATUSES = ["open", "expired", "paid", "granted", "refunded", "refund_needed", "disputed"] as const;

/** The end of the days running now, through any queued back to back. */
function runningEnd(rows: unknown, now: number): string | null {
  const days = (Array.isArray(rows) ? rows : [])
    .map((r) => r as { starts_at?: unknown; ends_at?: unknown })
    .filter((r): r is { starts_at: string; ends_at: string } => typeof r.starts_at === "string" && typeof r.ends_at === "string")
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  let end: number | null = null;
  for (const r of days) {
    const from = Date.parse(r.starts_at);
    const to = Date.parse(r.ends_at);
    if (end === null ? from <= now && to > now : from <= end + 60_000 && to > end) end = to;
  }
  return end === null ? null : new Date(end).toISOString();
}

/** A place's Premier for its Upgrade page; with `sessionId` (Checkout's
 *  return) the server settles that purchase first and says how it stands.
 *  Throws when it can't be read. */
export async function readPremier(client: SupabaseClient, placeId: string, sessionId?: string | null): Promise<PremierView> {
  const res = await invokeAddEF<Record<string, unknown>>(client, "consumer-premier-anonymous-get", {
    place_id: placeId,
    ...(sessionId ? { session_id: sessionId } : {}),
  });
  const raw = (Array.isArray(res.packs) ? res.packs : []).find((p) => (p as { tier?: unknown })?.tier === 1) as Record<string, unknown> | undefined;
  const pack: PremierPack | null = raw && typeof raw.price_cents === "number" && raw.price_cents > 0
    ? { priceCents: raw.price_cents, available: raw.available === true, code: str(raw.code), notice: str(raw.notice), endsAt: str(raw.ends_at) }
    : null;
  const bought = res.purchase as Record<string, unknown> | null | undefined;
  const status = STATUSES.find((s) => s === bought?.status);
  return {
    level: typeof res.level === "number" ? res.level : 0,
    claimed: res.owner === "other" || res.owner === "you",
    until: runningEnd(res.refill, Date.now()),
    pack,
    noRefund: sentenceOf(res.no_refund),
    codesOn: res.partner_codes === true,
    ...(bought === undefined ? {} : { purchase: bought && status ? { status, endsAt: str(bought.ends_at) } : null }),
  };
}

/** Check a typed referral code for this place's first Premier year. */
export async function checkPremierCode(client: SupabaseClient, placeId: string, code: string, listCents: number[]): Promise<CodeAnswer> {
  try {
    const res = await invokeAddEF<{ partner_code?: unknown; discount_percent?: unknown; prices?: unknown }>(
      client,
      "consumer-premier-anonymous-get",
      { place_id: placeId, partner_code: code, list_cents: listCents },
    );
    const stored = str(res.partner_code);
    const prices: Record<number, number> = {};
    for (const p of Array.isArray(res.prices) ? (res.prices as Record<string, unknown>[]) : []) {
      if (typeof p?.list_cents === "number" && typeof p.charge_cents === "number") prices[p.list_cents] = p.charge_cents;
    }
    if (!stored || typeof res.discount_percent !== "number" || listCents.some((c) => prices[c] === undefined)) {
      return { kind: "refused", message: null };
    }
    return { kind: "ok", code: { code: stored, percent: res.discount_percent, prices } };
  } catch (err) {
    return { kind: "refused", message: sentenceOf((err as { body?: { message?: unknown } | null })?.body?.message) };
  }
}

export type PremierStart =
  | { kind: "checkout"; url: string }
  /** The referral code was refused: its sentence goes under the field. */
  | { kind: "code"; message: Sentence }
  /** The server's word (owner_only, in_progress, slow_down…), or null. */
  | { kind: "refused"; code: string | null };

/** Open Stripe Checkout for a year of Premier for this place. */
export async function startPremier(
  client: SupabaseClient,
  input: { placeId: string; returnUrl: string; code?: string | null },
): Promise<PremierStart> {
  try {
    const res = await invokeAddEF<{ url?: unknown }>(client, "consumer-premier-anonymous-start", {
      place_id: input.placeId,
      return_url: input.returnUrl,
      ...(input.code ? { partner_code: input.code } : {}),
    });
    if (typeof res.url === "string" && res.url.startsWith("https://")) return { kind: "checkout", url: res.url };
    return { kind: "refused", code: null };
  } catch (err) {
    const e = err as { code?: unknown; body?: { message?: unknown } | null };
    const message = input.code ? sentenceOf(e.body?.message) : null;
    if (message && (message.en || message.es)) return { kind: "code", message };
    return { kind: "refused", code: typeof e.code === "string" ? e.code : null };
  }
}
