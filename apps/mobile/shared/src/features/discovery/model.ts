import { googleTypeEmoji } from "@/generated/shared/lib/google-type-emoji";
import { formatCompactCount } from "@/generated/shared/lib/format";
import { cardBonuses, type CardBonus, type OfferInput } from "@/generated/shared/lib/offers";
import { formatPlacePriceLevelSymbols } from "@/generated/shared/lib/place-price";
import { computeOpenState } from "@/generated/shared/place-to-detail-helpers";
import i18n from "@/lib/i18n/config";

export type Point = { lat: number; lng: number };
/** `savedId`: the guest's saved address it is (MESITA-6914), a point that
 *  ranks like Current location; absent for Current location and a city. */
export type ActiveLocation = Point & { name: string; savedId?: string };

/** The built-in pin (MESITA-5008). A guest with nothing stored, and every
 *  anonymous profile, starts here. The campus point the web app uses. */
export const DISTRITO_TEC: ActiveLocation = {
  lat: 25.6514,
  lng: -100.2895,
  name: "Distrito Tec",
};

/** A stored choice, or Distrito Tec when the phone has none. */
export function withDefaultLocation(stored: ActiveLocation | null): ActiveLocation {
  return stored ?? DISTRITO_TEC;
}

/** The server's score parts (the temporary score label, MESITA-4449). */
export type Area = {
  final: number | null;
  google?: number | null;
  foursquare: { boost: number | null } | null;
  signals: { proximity: number | null };
  premierBoost: number | null;
  selectedFactor: number | null;
  /** Timing's multiplier (MESITA-5253); undefined from an older EF. */
  timing?: number | null;
};

/** Home's likes preview (MESITA-5226; named since MESITA-5687, the phone's
 *  MESITA-5717): the server's three newest likers in its order, the stored
 *  total, and the first name of the first face. A face is the photo, else its
 *  initials. `sex` and `age` still ride the wire; the bar does not draw them.
 *  No id, no other name. */
export type PlaceLikes = {
  total: number;
  faces: {
    avatarUrl: string | null;
    sex: "female" | "male" | "other" | null;
    age: number | null;
    /** One or two capitals for a face with no photo; null on an older answer. */
    initials: string | null;
  }[];
  /** Null when the lead gave no first name, or on an older answer. */
  lead: { name: string } | null;
};

export type CatalogPlace = {
  id: string;
  slug: string | null;
  name: string;
  category: string | null;
  /** The raw Google type: the placeholder's emoji. */
  googleType?: string | null;
  photo: string | null;
  priceLevel: number | null;
  priceRange?: string | null;
  rating: number | null;
  reviews: number | null;
  /** The place's followers on each network; absent from an older answer. */
  instagramFollowers?: number | null;
  facebookFollowers?: number | null;
  hours: unknown;
  openNow?: boolean | null;
  opensAt?: string | null;
  closesAt?: string | null;
  timezone: string | null;
  zone: string | null;
  distanceKm: number | null;
  isPremier: boolean;
  isAd: boolean;
  /** Reserve shows when the place takes reservations and has a phone. */
  reservable?: boolean;
  lat: number | null;
  lng: number | null;
  /** A Google result Mesita has no profile for: no photo, Generate Profile. */
  googleOnly?: boolean;
  googleId?: string | null;
  offers?: OfferInput | null;
  area?: Area | null;
  lane?: string | null;
  likes?: PlaceLikes | null;
};

export const PAGE = 20;

/** Where batch round `page` (0 = the first screen) starts and ends in
 *  `order` (MESITA-5429): a round is every lane's Batch
 *  size woven, so every page is one round. With no rounds (an older EF):
 *  the first page, then pages of PAGE. */
function roundSpan(weaves: readonly number[], firstPage: number, page: number): [number, number] {
  if (weaves.length === 0) {
    const from = page === 0 ? 0 : firstPage + (page - 1) * PAGE;
    return [from, page === 0 ? firstPage : from + PAGE];
  }
  let from = 0;
  for (let i = 0; i < page && i < weaves.length; i++) from += weaves[i];
  return [from, page < weaves.length ? from + weaves[page] : from];
}

/** The ranked ids of one page after the first: the next batch round. */
export function pageIds(order: readonly string[], weaves: readonly number[], firstPage: number, page: number): string[] {
  const [from, to] = roundSpan(weaves, firstPage, page);
  return order.slice(from, to);
}

/** The batch round of `order` position `at`, or null with no rounds. */
export function roundAt(at: number, weaves: readonly number[]): number | null {
  if (weaves.length === 0 || at < 0) return null;
  let end = 0;
  for (let i = 0; i < weaves.length; i++) {
    end += weaves[i];
    if (at < end) return i;
  }
  return weaves.length;
}

/** Each place once, whatever the pages repeat. */
export function uniquePlaces(pages: readonly (readonly CatalogPlace[])[]): CatalogPlace[] {
  return [...new Map(pages.flat().map((p) => [p.id, p])).values()];
}

export type Facts = {
  kind: string | null;
  price: string | null;
  open: { now: boolean; when: string | null } | null;
  /** Kilometres only. The neighborhood stays off the card (MESITA-5041). */
  distance: string | null;
};

/** The words after Open or Closed. Tomorrow drops the clock so the row
 *  fits; a close later today, or an open place, keeps the hour. */
function hoursTail(openNow: boolean, when: string | null | undefined): string | null {
  const label = when?.trim();
  if (!label) return null;
  if (!openNow && /^tomorrow\b/i.test(label)) return i18n.t("home.label.openTomorrow");
  return openNow ? `until ${label}` : `opens ${label}`;
}

/** Past this a card shows no distance. */
const FAR_KM = 50;

/** Open or Closed and its hour; null when the hours are unknown. */
export function openFactOf(
  p: { hours: unknown; timezone: string | null } & Partial<Pick<CatalogPlace, "openNow" | "opensAt" | "closesAt">>,
): Facts["open"] {
  const state = computeOpenState(p.hours, p.timezone ?? undefined);
  const now = p.openNow ?? state.open_now;
  // The computed close first, then the column; none while open is a 24 h place.
  const closes = state.open_now === true ? state.closes_at || null : (state.closes_at || null) ?? p.closesAt ?? null;
  const opens = p.opensAt ?? (state.opens_at || null);
  return now === null || now === undefined ? null : { now, when: hoursTail(now, now ? closes : opens) };
}

/** A card's lines. A fact that is missing drops; nothing is guessed. The
 *  web's cardFacts with enrichPlaceOverview's fallbacks. */
export function factsOf(p: CatalogPlace): Facts {
  const kind = p.category?.trim() && p.category.trim().toLowerCase() !== "undefined" ? p.category : null;
  const km = p.distanceKm;
  // Rounded before the choice, so 9.95 to 9.99 read "10 km", never "10.0 km".
  const tenths = km === null ? 0 : Math.round(km * 10) / 10;
  // No distance line past 50 km (MESITA-6958): a guest far from every place
  // read "2479 km" on each card.
  const distance = km !== null && km > 0 && km <= FAR_KM ? `${tenths < 10 ? tenths.toFixed(1) : Math.round(km)} km` : null;
  return {
    kind,
    // THE TIER, NEVER THE MONEY (Pato, MESITA-7673): "$" to "$$$$" from the
    // place's own price level; no level, no price, never one worked out of a
    // range. The place screen keeps the range.
    price: formatPlacePriceLevelSymbols(p.priceLevel),
    open: openFactOf(p),
    distance,
  };
}

/** THE CARD'S NETWORK COUNTERS (MESITA-7687, the web's cardNetworks):
 *  Instagram, then Facebook, each its followers in short ("116K"). A network
 *  with none on record is left out; a Google-only row has none. Never
 *  Google's stars (MESITA-6802). */
export function networksOf(p: Pick<CatalogPlace, "instagramFollowers" | "facebookFollowers" | "googleOnly">): { key: "instagram" | "facebook"; count: string }[] {
  if (p.googleOnly) return [];
  const rows: ["instagram" | "facebook", number | null | undefined][] = [
    ["instagram", p.instagramFollowers],
    ["facebook", p.facebookFollowers],
  ];
  return rows.flatMap(([key, n]) => (typeof n === "number" && n > 0 ? [{ key, count: formatCompactCount(n) }] : []));
}

export type Placeholder = { kind: "emoji"; emoji: string } | { kind: "initial"; text: string };

/** What a card draws with no photo: the web's placePlaceholder. */
export function placeholderOf(p: Pick<CatalogPlace, "name" | "googleType">): Placeholder {
  const emoji = googleTypeEmoji(p.googleType);
  if (emoji) return { kind: "emoji", emoji };
  return { kind: "initial", text: p.name.trim().slice(0, 1).toUpperCase() || "·" };
}

/** THE CARD'S BONUS BUTTONS (MESITA-7659, Pato 2026-12-22): Buy and Bid
 *  only, the shared rule's (cardBonuses): the highest voucher bonus on sale
 *  here, and the bonus a bid starts at where the place takes bids. No Pay
 *  box. None for a Google-only row. It was one "Discounts" cell
 *  (MESITA-5145, MESITA-6547). */
export function cardBonusesOf(p: Pick<CatalogPlace, "offers" | "googleOnly">): CardBonus[] {
  return cardBonuses(p.googleOnly ? null : p.offers);
}

/** `code`: the guest's share code (MESITA-5060), so the opens and new guests
 *  this link brings are counted. */
export function shareUrl(p: Pick<CatalogPlace, "id" | "slug">, code: string | null = null): string {
  const url = `https://mesita.ai/place/${encodeURIComponent(p.slug || p.id)}`;
  return code ? `${url}?s=${encodeURIComponent(code)}` : url;
}

export function readActiveLocation(raw: string | null): ActiveLocation | null {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<ActiveLocation> | null;
    if (!v || typeof v.lat !== "number" || typeof v.lng !== "number") return null;
    const name = typeof v.name === "string" ? v.name : i18n.t("home.label.yourLocation");
    return typeof v.savedId === "string" && v.savedId ? { lat: v.lat, lng: v.lng, name, savedId: v.savedId } : { lat: v.lat, lng: v.lng, name };
  } catch {
    return null;
  }
}
