import { z } from "zod";

import { moneyLabel } from "@/generated/shared/lib/money";
import { callEdge } from "@/lib/edge";

// PREMIER'S UPGRADE PAGE (MESITA-6289;
// docs/premier/upgrade-page.md). A signed-in guest buys a
// year of Premier for a place nobody owns yet, or for their own
// claimed place. Every amount, date, refusal and outcome line is the
// server's (consumer-premier-refill-get · -start); nothing here computes
// money. Premier is the one plan (MESITA-6696): tier 1 on the wire.

/** Premier's tier on the wire. */
const PREMIER_TIER = 1;
type RefillKind = "new" | "renew";

type RefillPack = {
  tier: 1;
  price_cents: number;
  currency: string;
  available: boolean;
  code?: string;
  notice?: string;
  kind?: RefillKind;
  ends_at?: string;
};

type RefillDays = { tier: number; starts_at: string; ends_at: string; source: string };

type RefillPurchase = { status: string; line: string };

export type PlaceBoost = {
  level: 0 | 1;
  plans: boolean;
  no_refund: unknown;
  signed_in: boolean;
  owner: "none" | "you" | "other";
  refill: RefillDays[];
  packs: RefillPack[];
  purchase: RefillPurchase | null;
};

const opt = <T extends z.ZodType>(schema: T) => schema.nullish().transform((v) => v ?? undefined).catch(undefined);

const packSchema = z.object({
  tier: z.literal(1),
  price_cents: z.number(),
  currency: z.string().catch("usd"),
  available: z.boolean().catch(false),
  code: opt(z.string()),
  notice: opt(z.string()),
  kind: opt(z.enum(["new", "renew"])),
  ends_at: opt(z.string()),
});

const boostSchema = z.object({
  level: z.union([z.literal(0), z.literal(1)]).catch(0),
  plans: z.boolean().catch(false),
  no_refund: z.unknown().optional(),
  signed_in: z.boolean().catch(false),
  owner: z.enum(["none", "you", "other"]).catch("none"),
  refill: z
    .array(z.object({ tier: z.number(), starts_at: z.string(), ends_at: z.string(), source: z.string().catch("purchase") }))
    .catch([]),
  packs: z.array(packSchema).catch([]),
  purchase: z
    .object({ status: z.string(), line: z.string().catch("") })
    .nullish()
    .catch(null),
});

/** consumer-premier-refill-get. `sessionId`: Checkout's return (?refill=),
 *  so the answer says what that purchase came to. */
export async function getBoost(placeId: string, sessionId?: string | null, signal?: AbortSignal): Promise<PlaceBoost> {
  const row = await callEdge(
    "consumer-premier-refill-get",
    { place_id: placeId, ...(sessionId ? { session_id: sessionId } : {}) },
    boostSchema,
    { signal },
  );
  return { ...row, no_refund: row.no_refund ?? null, purchase: row.purchase ?? null };
}

/** consumer-premier-upgrade-start (MESITA-6467): an Upgrade press goes
 *  through the place's claim. `tier`: pick a plan and pay; `claim`: claim the
 *  place first, carrying `flow_id`. Someone else's place throws an EdgeError
 *  with code place_managed_by_owner. */
export async function upgradeStart(placeId: string): Promise<{ next: "tier" | "claim"; flowId: string | null }> {
  const r = await callEdge(
    "consumer-premier-upgrade-start",
    { place_id: placeId },
    z.object({ next: z.enum(["tier", "claim"]), flow_id: z.string().nullish().catch(null) }),
    { mutation: true },
  );
  return { next: r.next, flowId: r.flow_id ?? null };
}

/** consumer-premier-refill-start: the Checkout page to open. A refusal
 *  throws an EdgeError whose `code` is a refusedKey code. */
export async function startRefill(input: {
  placeId: string;
  returnUrl: string;
  /** The upgrade flow (MESITA-6467). */
  flowId?: string | null;
}): Promise<{ url: string }> {
  return callEdge(
    "consumer-premier-refill-start",
    {
      place_id: input.placeId,
      tier: PREMIER_TIER,
      return_url: input.returnUrl,
      ...(input.flowId ? { flow_id: input.flowId } : {}),
    },
    z.object({ url: z.string().url() }),
    { mutation: true },
  );
}

/** "Mesita Free", "Mesita Premier". */
export function suitePlanName(level: 0 | 1): string {
  return level === 1 ? "Mesita Premier" : "Mesita Free";
}

const REFUSED = new Set([
  "not_found",
  "archived",
  "unlisted",
  "cap_reached",
  "in_progress",
  "stripe_unavailable",
  "owner_only",
  "place_managed_by_owner",
  "claim_required",
]);

/** A refused pack's catalog key: upgrade.refused.<code>, else `other`. */
export function refusedKey(code: string | null | undefined): string {
  return code && REFUSED.has(code) ? `upgrade.refused.${code}` : "upgrade.refused.other";
}

export function packPrice(p: Pick<RefillPack, "price_cents" | "currency">): string {
  return moneyLabel(p.price_cents, p.currency || "USD");
}

const DATE_LOCALE: Record<string, string> = { en: "en-US", es: "es-MX" };

/** A plan's end date with its year, in the guest's language, in UTC like
 *  the server's Checkout line: "Dec 3, 2027". */
export function planDate(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(DATE_LOCALE[locale.slice(0, 2).toLowerCase()] ?? "en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

const NO_REFUND_FALLBACK: Record<string, string> = {
  en: "No refunds once the place is added or the plan starts.",
  es: "No hay reembolsos una vez agregado el lugar o iniciado el plan.",
};

/** The server's configured no-refunds line ({ en, es }) in the guest's
 *  language, else its default (_shared/wallet/checkout-copy.ts). */
export function placeNoRefund(raw: unknown, locale: string): string {
  const lang = locale.slice(0, 2).toLowerCase() in NO_REFUND_FALLBACK ? locale.slice(0, 2).toLowerCase() : "en";
  const said = raw && typeof raw === "object" ? (raw as Record<string, unknown>)[lang] : undefined;
  return typeof said === "string" && said.trim() !== "" ? said.trim() : NO_REFUND_FALLBACK[lang];
}

/** The end of the unbroken Premier days running at `now`. */
export function runningEnd(refill: readonly RefillDays[], now: number = Date.now()): string | null {
  const rows = refill
    .filter((r) => Date.parse(r.ends_at) > now)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  if (rows.length === 0) return null;
  const first = rows.find((r) => Date.parse(r.starts_at) <= now) ?? rows[0];
  let end = first;
  for (const r of rows) {
    if (r === first || Date.parse(r.starts_at) > Date.parse(end.ends_at)) continue;
    if (Date.parse(r.ends_at) > Date.parse(end.ends_at)) end = r;
  }
  return end.ends_at;
}

/** When the Premier days running now end; null on Free. */
export function currentPlan(boost: Pick<PlaceBoost, "level" | "refill">, now: number = Date.now()): { ends_at: string } | null {
  if (boost.level !== 1) return null;
  const ends = runningEnd(boost.refill, now);
  return ends ? { ends_at: ends } : null;
}

/** Claimed by its owner and Premier now: the Upgrade page says it is already
 *  upgraded (MESITA-7144). */
export function isAlreadyUpgraded(boost: Pick<PlaceBoost, "level" | "owner">): boolean {
  return boost.level > 0 && boost.owner !== "none";
}

type PlanOffer = { kind: RefillKind; pack: RefillPack; buyable: boolean };

/** What the page offers after the current plan, from the server's pack
 *  alone: Premier on Free, its renewal on Premier; a refused pack has no
 *  button. Null when the server sent no pack. */
export function planOffer(boost: Pick<PlaceBoost, "level" | "packs">): PlanOffer | null {
  const pack = boost.packs[0];
  if (!pack) return null;
  return { kind: pack.kind ?? (boost.level === 1 ? "renew" : "new"), pack, buyable: pack.available && !!pack.kind };
}

const endDay = (iso: string | undefined) => {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(ms) ? null : new Date(ms).toISOString().slice(0, 10);
};

/** A fresh read still offers the pack on the button: same amount,
 *  currency, availability, kind and end day. */
export function samePack(a: RefillPack | undefined, b: RefillPack | undefined): boolean {
  return (
    !!a &&
    !!b &&
    a.price_cents === b.price_cents &&
    a.currency === b.currency &&
    a.available === b.available &&
    (a.kind ?? null) === (b.kind ?? null) &&
    endDay(a.ends_at) === endDay(b.ends_at)
  );
}

/** Ask again this often, for this long, while a returned payment is open. */
export const REFILL_POLL_MS = 2_500;
export const REFILL_POLL_FOR_MS = 20_000;

/** What a read with Checkout's session says:
 *  `wait` reads again; `granted` the server's line as good news; `confirming`
 *  still open once the wait is over; `said` the server's line as it is. */
type RefillOutcome =
  | { kind: "none" }
  | { kind: "wait" }
  | { kind: "granted"; line: string }
  | { kind: "confirming" }
  | { kind: "said"; line: string };

export function refillOutcome(purchase: RefillPurchase | null, elapsedMs: number): RefillOutcome {
  if (!purchase) return { kind: "none" };
  if (purchase.status === "granted") return { kind: "granted", line: `${purchase.line}.` };
  if (purchase.status === "open") return elapsedMs < REFILL_POLL_FOR_MS ? { kind: "wait" } : { kind: "confirming" };
  return { kind: "said", line: `${purchase.line}.` };
}
