import { callFunction } from "./functions";

// Premier's door (docs/future/go-premier.md). The server prices, sells and
// settles; this reads its answer. Server only.

export type Purchase = {
  status: "open" | "expired" | "paid" | "granted" | "refunded" | "refund_needed" | "disputed";
  endsAt: string | null;
};

export type PremierView = {
  claimed: boolean;
  /** The end of the days running now, with any queued right behind. */
  until: string | null;
  /** What one more payment buys; null when the server did not price it. */
  offer: { cents: number; days: number; available: boolean; code: string | null } | null;
  /** When someone else's open payment ends, at the latest. */
  busyUntil: string | null;
  noRefund: { en: string; "es-MX": string } | null;
  /** The payment asked about; null when it is not one of this place's. */
  purchase: Purchase | null;
};

const STATUSES: readonly string[] = ["open", "expired", "paid", "granted", "refunded", "refund_needed", "disputed"];
const text = (v: unknown) => (typeof v === "string" && v ? v : null);

/** Days queued back to back read as one run. */
function runningEnd(rows: unknown, now: number): string | null {
  const days = (Array.isArray(rows) ? rows : [])
    .map((r: { starts_at?: unknown; ends_at?: unknown } | null) => [Date.parse(String(r?.starts_at)), Date.parse(String(r?.ends_at))] as const)
    .filter(([from, to]) => !Number.isNaN(from) && !Number.isNaN(to))
    .sort((a, b) => a[0] - b[0]);
  let end: number | null = null;
  for (const [from, to] of days) {
    if (end === null ? from <= now && to > now : from <= end + 60_000 && to > end) end = to;
  }
  return end === null ? null : new Date(end).toISOString();
}

export function premierView(raw: Record<string, unknown>, now = Date.now()): PremierView {
  const packs = (Array.isArray(raw.packs) ? raw.packs : []) as Array<Record<string, unknown> | null>;
  const pack = packs.find((p) => p?.tier === 1);
  const cents = pack?.price_cents;
  const days = pack?.days;
  const bought = raw.purchase as Record<string, unknown> | null | undefined;
  const line = raw.no_refund as { en?: unknown; es?: unknown } | null | undefined;
  const [en, es] = [text(line?.en), text(line?.es)];
  return {
    claimed: raw.owner === "other",
    until: runningEnd(raw.refill, now),
    offer: Number.isInteger(cents) && (cents as number) > 0 && Number.isInteger(days)
      ? { cents: cents as number, days: days as number, available: pack?.available === true, code: text(pack?.code) }
      : null,
    busyUntil: text(raw.busy_until),
    noRefund: en && es ? { en, "es-MX": es } : null,
    purchase: bought && STATUSES.includes(String(bought.status))
      ? { status: bought.status as Purchase["status"], endsAt: text(bought.ends_at) }
      : null,
  };
}

/** The place's Premier; with `sessionId` the server settles that payment
 *  first. Null when it can't be read. */
export async function readPremier(placeId: string, sessionId: string | null): Promise<PremierView | null> {
  const answer = await callFunction<Record<string, unknown>>("consumer-premier-anonymous-get", {
    place_id: placeId,
    ...(sessionId ? { session_id: sessionId } : {}),
  });
  return answer.ok ? premierView(answer.data) : null;
}

/** Opens the payment, or gives back the one this place already has open. */
export function startPremier(input: { placeId: string; shownCents: number; visitor: string | null }) {
  return callFunction<{ url?: unknown; session_id?: unknown }>(
    "consumer-premier-anonymous-start",
    {
      place_id: input.placeId,
      return_url: `https://go.mesita.ai/premier?place=${input.placeId}`,
      shown_cents: input.shownCents,
    },
    { timeoutMs: 20_000, visitor: input.visitor },
  );
}

// ── The payment this browser opened ─────────────────────────────────────────
// Kept so opening the link again finds it, back from Stripe or not. The
// payment itself closes 31 minutes after it opens (CHECKOUT_TTL_SEC).

export const PURCHASE_COOKIE = "go_premier";
export const PURCHASE_COOKIE_SECONDS = 2 * 60 * 60;

const SESSION = /^cs_[A-Za-z0-9_]{1,200}$/;
export const isSession = (v: unknown): v is string => typeof v === "string" && SESSION.test(v);

export const keptPurchase = (placeId: string, sessionId: string) => `${placeId}.${sessionId}`;

/** The payment kept for this place, never another's. */
export function sessionKept(cookie: string | undefined, placeId: string): string | null {
  const [place, session] = (cookie ?? "").split(".");
  return place === placeId && isSession(session) ? session : null;
}
