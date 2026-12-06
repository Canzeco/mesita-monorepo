// Mesita Premier on the place screen (MESITA-3168; Premier MESITA-2925,
// Boost MESITA-2789, Spotlight MESITA-1998): any signed-in guest buys an
// Upgrade for an unclaimed place, and only its owner for a claimed one (MESITA-5668:
// everyone else is refused `owner_only`) (Refill until MESITA-3175, Boost until MESITA-3199) — one year of Premier 2X or
// Premier 5X (MESITA-3386; 3 months until then), paid once, no renewal. The recurring Premier
// Subscription is the Business app's. Every amount, date and line here comes
// from the server (consumer-premier-refill-get): this file never
// computes money. Tier on the wire is the integer 1 = 2X, 2 = 5X.

import type { SupabaseClient } from "@supabase/supabase-js";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { invokeEF } from "./_invoke";

export type TierRank = 1 | 2;

/** The two Upgrades, in the Genesis words (MESITA-6025): one purchase is an
 *  Upgrade to Premier Pro or Premier Max. Each sells what the place gets, and `priority` is the
 *  factor the ranking applies (Home's list and the Map). `plan` is the place
 *  plan with that level (MESITA-3230, Pato: "what you are buying is Mesita Pro
 *  and Mesita Max"): the level is a plan's one perk, so the words are true, but
 *  a guest buys days and never starts a subscription (MESITA-3175). Prices come
 *  from the server. */
export const BOOST_TIERS = [
  {
    rank: 1,
    label: "Upgrade to Premier Pro",
    plan: "Premier Pro",
    priority: "Premier 2X",
    blurb: "Moves the place up on Home and the Map",
  },
  {
    rank: 2,
    label: "Upgrade to Premier Max",
    plan: "Premier Max",
    priority: "Premier 5X",
    blurb: "The biggest lift on Home and the Map",
  },
] as const satisfies ReadonlyArray<{
  rank: TierRank;
  label: string;
  plan: string;
  priority: string;
  blurb: string;
}>;

const SUITE_PLAN: Record<number, string> = { 0: "Free", 1: "Pro", 2: "Max" };

/** A level by its plan's name: "Mesita Free", "Mesita Pro", "Mesita Max"
 *  (MESITA-3329, Pato: "don't mention mesita suite pro ... just mention
 *  Mesita Free and Mesita Pro and Mesita Max for clarity"; "Mesita Suite
 *  Pro" from MESITA-3257 until then); a tier this build does not know reads
 *  plain "Mesita", never `undefined` (MESITA-3041). */
export function suitePlanName(tier: number): string {
  const plan = SUITE_PLAN[tier];
  return plan ? `Mesita ${plan}` : "Mesita";
}

export type RefillPack = {
  tier: TierRank;
  days: number;
  price_cents: number;
  currency: string;
  /** False when the place can't take this pack now (`code` says why). */
  available: boolean;
  code?: string;
  /** The place already runs at or above this tier: buying keeps it there. */
  notice?: string;
  /** What the server would sell now (genesis_premier_plans, MESITA-5703):
   *  a first year, Pro to Max for the difference, or one more year. With it
   *  `price_cents` is what Checkout charges and `ends_at` the plan's end
   *  date after paying. Absent on a refused pack and with the flag off. */
  kind?: RefillKind;
  ends_at?: string;
};

export type RefillKind = "new" | "upgrade" | "renew";

/** Refill days running or queued: who gave them (Mesita, a code, a guest). */
export type RefillDays = {
  tier: number;
  starts_at: string;
  ends_at: string;
  source: "admin" | "purchase";
};

export type PurchaseStatus =
  "open" | "expired" | "paid" | "granted" | "refunded" | "refund_needed";

/** What a Checkout came to (consumer-premier-refill-get with
 *  `session_id`), with the server's one line for the guest. */
export type RefillPurchase = {
  status: PurchaseStatus;
  line: string;
  tier: number;
  ends_at: string | null;
};

export type PlaceBoost = {
  level: 0 | 1 | 2;
  /** genesis_premier_plans is on (MESITA-5747): the page shows the current
   *  plan and only what can be bought next. Absent or false: the page from
   *  before. */
  plans?: boolean;
  /** The no-refunds line for what a place pays Mesita (MESITA-5670),
   *  { en, es }; read it with placeNoRefund. */
  no_refund?: unknown;
  signed_in: boolean;
  /** Who runs the place (MESITA-3203), never their name or email. Absent on a
   *  read kept from before it shipped. */
  owner?: "none" | "you" | "other";
  refill: RefillDays[];
  /** The place's own Subscription period running now (Business app). */
  subscription: { tier: number; ends_at: string } | null;
  packs: RefillPack[];
  purchase?: RefillPurchase | null;
};

/** What a refused pack means, in one line (the server's `code`). */
export const START_REFUSED: Record<string, string> = {
  not_found: "This place isn't on Mesita yet.",
  archived: "This place is closed on Mesita.",
  unlisted: "This place is hidden on Mesita right now.",
  paid_higher: "This place's own plan is already higher.",
  cap_reached: "This place has a year of Upgrades queued already.",
  // MESITA-5703's refusals (the server's REFILL_REFUSED words).
  downgrade: "This place has Mesita Max running; Mesita Pro can't replace it.",
  upgrade_needed:
    "This place has Mesita Pro running; moving it to Mesita Max isn't open yet.",
  no_pro: "This place's Mesita Pro has ended; reload to see the plans.",
  in_progress:
    "A payment for a plan at this place is already open. Try again in a few minutes.",
  stripe_unavailable: "Payments are not available right now.",
  // MESITA-5668's refusal, in the words of the Upgrade page's owner state
  // (MESITA-5730).
  owner_only: "The owner manages this place's plan from Mesita Business.",
  // MESITA-5752: the start could not check the partner code.
  partner_code_unavailable: "The code could not be checked. Try again.",
};

/** The page's own words for a refusal (MESITA-5900): the catalog's
 *  `upgrade.refused.<code>` in the guest's language, the server's English
 *  (START_REFUSED) as the default, else the catalog's `other`. */
export function refusedKey(code: string | null | undefined): {
  key: string;
  defaultValue: string;
} {
  const english = code ? START_REFUSED[code] : undefined;
  return english
    ? { key: `upgrade.refused.${code}`, defaultValue: english }
    : { key: "upgrade.refused.other", defaultValue: "Not for sale here now." };
}

export async function apiGetBoost(
  client: SupabaseClient,
  placeId: string,
  sessionId?: string,
): Promise<PlaceBoost> {
  return await invokeEF<PlaceBoost>(client, "consumer-premier-refill-get", {
    place_id: placeId,
    ...(sessionId ? { session_id: sessionId } : {}),
  });
}

/** Opens Checkout for a pack. Resolves to the Checkout page to send the
 *  guest to. A refusal throws an EFError whose `code` is a START_REFUSED
 *  key, or a refused partner code (partner-code.ts partnerRefusalOf).
 *  `partnerCode`: a code the check answered ok (MESITA-5761); the server
 *  checks it again and takes its discount. */
export async function apiStartRefill(
  client: SupabaseClient,
  input: { placeId: string; tier: TierRank; returnUrl: string; partnerCode?: string | null },
): Promise<{ url: string; notice?: string }> {
  return await invokeEF<{ url: string; notice?: string }>(
    client,
    "consumer-premier-refill-start",
    {
      place_id: input.placeId,
      tier: input.tier,
      return_url: input.returnUrl,
      ...(input.partnerCode ? { partner_code: input.partnerCode } : {}),
    },
  );
}

/** A plan's price in the one money format: "US$99", "US$999". Never a bare
 *  "$", which reads as pesos in Mexico (Pato, MESITA-3919: "mention the
 *  actual price"); it matches the Stripe Checkout line the server writes
 *  (MESITA-5616). Whole dollars drop the cents. */
export function usd(cents: number): string {
  return moneyLabel(cents, "USD");
}

/** One row the Upgrade page may sell (MESITA-5747). `kind` is the server's;
 *  on a refused pack, which carries none, it is what the row would have
 *  been, so the row still says "Renew Mesita Max" beside why it can't. */
export type PlanRow = {
  tier: TierRank;
  kind: RefillKind;
  pack: RefillPack;
  /** A button shows only on a pack the server sells now. */
  buyable: boolean;
};

/** What the page offers after the current plan, decided by the server's
 *  packs alone: never a tier below the plan running (Pato, 2026-12-04:
 *  "upgrades only go up"), so a Max place shows no Pro row, and a refused
 *  pack (a renewal already queued: cap_reached) is a row with no button,
 *  so nothing is paid twice. No plan: Pro, then Max. A plan: the upgrade
 *  first, then the renewal. */
export function planRows(
  boost: Pick<PlaceBoost, "level" | "refill" | "packs">,
): PlanRow[] {
  const current = currentPlan(boost);
  const level = current?.tier ?? boost.level;
  const rows: PlanRow[] = [];
  for (const tier of [1, 2] as const) {
    const pack = boost.packs.find((p) => p.tier === tier);
    if (!pack) continue;
    if (tier < level || pack.code === "downgrade") continue;
    const kind: RefillKind =
      pack.kind ??
      (level === tier
        ? "renew"
        : level === 1 && tier === 2
          ? "upgrade"
          : "new");
    rows.push({ tier, kind, pack, buyable: pack.available && !!pack.kind });
  }
  const order: Record<RefillKind, number> = { new: 0, upgrade: 1, renew: 2 };
  return rows.sort((a, b) => order[a.kind] - order[b.kind] || a.tier - b.tier);
}

/** An amount in the one money format with the server's currency. */
export function packPrice(
  p: Pick<RefillPack, "price_cents" | "currency">,
): string {
  return moneyLabel(p.price_cents, p.currency || "USD");
}

/** A plan's end date with its year, in the guest's language and in UTC like
 *  the server's Checkout line: "Dec 3, 2027", "3 dic 2027", "3 de dez. de 2027". */
export function planDate(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(dateLocale(locale), {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** The page's three languages (MESITA-5734): "es…" reads Spanish, "pt…"
 *  Portuguese, any other English. */
type PageLang = "en" | "es" | "pt";
function pageLang(locale: string | null | undefined): PageLang {
  const l = (locale ?? "").toLowerCase();
  return l.startsWith("es") ? "es" : l.startsWith("pt") ? "pt" : "en";
}

const DATE_LOCALE: Record<PageLang, string> = {
  en: "en-US",
  es: "es-MX",
  pt: "pt-BR",
};
const dateLocale = (locale: string | null | undefined) =>
  DATE_LOCALE[pageLang(locale)];

/** Only for a read that lacks the line (an older server): the server's
 *  default (_shared/wallet/checkout-copy.ts `place_no_refund`), never the
 *  live wording, which Admin › Offers edits. Admin keeps the line in English
 *  and Spanish only, so a Portuguese reader reads the default in Portuguese
 *  (MESITA-5900: the page reads in one language), or the read's `pt` once
 *  the server sends one. */
const PLACE_NO_REFUND_FALLBACK: Record<PageLang, string> = {
  en: "No refunds once the place is added or the plan starts.",
  es: "No hay reembolsos una vez agregado el lugar o iniciado el plan.",
  pt: "Sem reembolso depois que o lugar for adicionado ou o plano começar.",
};

/** The read's `no_refund` in the guest's language, else the default. */
export function placeNoRefund(
  raw: unknown,
  locale: string | null | undefined,
): string {
  const lang = pageLang(locale);
  const w =
    raw && typeof raw === "object"
      ? (raw as Record<string, unknown>)[lang]
      : undefined;
  return typeof w === "string" && w.trim() !== ""
    ? w.trim()
    : PLACE_NO_REFUND_FALLBACK[lang];
}

/** The tier the place runs now and the day the days running now end
 *  (MESITA-5900): the row of that tier running at `now`, carried on through
 *  every row of that tier that starts by its end (a renewal queued behind
 *  it), and stopped at a gap, so a later grant after a gap never moves the
 *  date. Null on Free or with no row of that tier (a read from before the
 *  days). */
export function currentPlan(
  boost: Pick<PlaceBoost, "level" | "refill">,
  now: number = Date.now(),
): { tier: 1 | 2; ends_at: string } | null {
  if (boost.level !== 1 && boost.level !== 2) return null;
  const ends_at = runningEnd(boost.refill, boost.level, now);
  return ends_at ? { tier: boost.level, ends_at } : null;
}

/** The end of the unbroken days of one tier running at `now`: the running
 *  row (else the first one not yet ended), then each row of the tier that
 *  starts by the end so far. Null with no such row. */
export function runningEnd(
  refill: readonly RefillDays[],
  tier: number,
  now: number = Date.now(),
): string | null {
  const rows = refill
    .filter((r) => r.tier === tier && Date.parse(r.ends_at) > now)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  if (rows.length === 0) return null;
  const first =
    rows.find((r) => Date.parse(r.starts_at) <= now) ?? rows[0];
  let end = first;
  for (const r of rows) {
    if (r === first) continue;
    if (Date.parse(r.starts_at) > Date.parse(end.ends_at)) continue;
    if (Date.parse(r.ends_at) > Date.parse(end.ends_at)) end = r;
  }
  return end.ends_at;
}

/** The day (UTC) an end date falls on; null when absent or unreadable. */
function endDay(iso: string | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString().slice(0, 10);
}

/** Whether a fresh read still offers the pack the guest saw: same amount,
 *  currency, availability, kind, and end date to the day. A first year's
 *  end is now() + 365 days on the server, so it moves on every read and is
 *  compared by day only. */
export function samePack(
  a: RefillPack | undefined,
  b: RefillPack | undefined,
): boolean {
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
