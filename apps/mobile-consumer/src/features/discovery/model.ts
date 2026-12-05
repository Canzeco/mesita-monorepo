import { formatCompactCount, formatRating } from "@/generated/shared/lib/format";
import { googleTypeEmoji } from "@/generated/shared/lib/google-type-emoji";
import { prepayPreviewPct, type OfferInput } from "@/generated/shared/lib/offers";
import { formatPlacePriceLevelSymbols } from "@/generated/shared/lib/place-price";
import { computeOpenState } from "@/generated/shared/place-to-detail-helpers";

export type Point = { lat: number; lng: number };
export type ActiveLocation = Point & { name: string };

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
  signals: { popularity: number | null; proximity: number | null };
  premierBoost: number | null;
  selectedFactor: number | null;
  /** Timing's multiplier and x (MESITA-5253); undefined from an older EF. */
  timing?: number | null;
  timingX?: number | null;
};

/** Home's likes preview (MESITA-5226; named since MESITA-5687, the phone's
 *  MESITA-5717): the server's top three likers in its order, the stored
 *  total, and the first name of the first face. A face is the photo, else its
 *  initials. `sex` and `age` still ride the wire; the bar does not draw them.
 *  No id, no other name. */
export type PlaceLikes = {
  total: number;
  faces: {
    avatarUrl: string | null;
    sex: "female" | "male" | "other" | null;
    age: number | null;
    guestClass: "regular" | "vip";
    /** One or two capitals for a face with no photo; null on an older answer. */
    initials: string | null;
  }[];
  /** Null when the lead gave no first name, or on an older answer. */
  lead: { name: string } | null;
};

/** The sentence beside the faces, and the bar's accessible label, the web's
 *  likesSentence (MESITA-5687): "Ana likes this" · "Ana and 1 other like
 *  this" · "Ana and 7,012 others like this". Null when the answer names no
 *  lead: the bar then reads as it did before the name. */
export function likesSentence(likes: PlaceLikes): string | null {
  const name = likes.lead?.name?.trim();
  if (!name) return null;
  const others = Math.max(0, Math.trunc(likes.total) - 1);
  if (others === 0) return `${name} likes this`;
  return `${name} and ${others.toLocaleString("en-US")} ${others === 1 ? "other" : "others"} like this`;
}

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
 *  `order` (MESITA-5429, the web's `pageEnd`): a round is every lane's Batch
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
  rating: string | null;
  reviews: string | null;
  open: { now: boolean; when: string | null } | null;
  /** Kilometres only. The neighborhood stays off the card (MESITA-5041). */
  distance: string | null;
};

/** The words after Open or Closed. Tomorrow drops the clock so the row
 *  fits; a close later today, or an open place, keeps the hour. */
function hoursTail(openNow: boolean, when: string | null | undefined): string | null {
  const label = when?.trim();
  if (!label) return null;
  if (!openNow && /^tomorrow\b/i.test(label)) return "Open tomorrow";
  return openNow ? `until ${label}` : `opens ${label}`;
}

/** $ to $$$$ from a price range's low end ("MX$200–300" → $$): the web's
 *  priceSymbolsFromRange (home/place-facts.tsx). */
function priceFromRange(range: string | null | undefined): string | null {
  const low = Number(range?.match(/[\d.,]+/)?.[0]?.replace(/,/g, ""));
  if (!Number.isFinite(low) || low <= 0) return null;
  return "$".repeat(low < 200 ? 1 : low < 300 ? 2 : low < 500 ? 3 : 4);
}

/** A card's lines. A fact that is missing drops; nothing is guessed. The
 *  web's cardFacts with enrichPlaceOverview's fallbacks. */
export function factsOf(p: CatalogPlace): Facts {
  const kind = p.category?.trim() && p.category.trim().toLowerCase() !== "undefined" ? p.category : null;
  const state = computeOpenState(p.hours, p.timezone ?? undefined);
  const now = p.openNow ?? state.open_now;
  // The computed close first, then the column; none while open is a 24 h place.
  const closes = state.open_now === true ? state.closes_at || null : (state.closes_at || null) ?? p.closesAt ?? null;
  const opens = p.opensAt ?? (state.opens_at || null);
  const km = p.distanceKm;
  const distance = km !== null && km > 0 ? `${km < 10 ? km.toFixed(1) : Math.round(km)} km` : null;
  return {
    kind,
    price: formatPlacePriceLevelSymbols(p.priceLevel) || priceFromRange(p.priceRange),
    rating: formatRating(p.rating),
    reviews: p.reviews && p.reviews > 0 ? formatCompactCount(p.reviews) : null,
    open: now === null || now === undefined ? null : { now, when: hoursTail(now, now ? closes : opens) },
    distance,
  };
}

export type Placeholder = { kind: "emoji"; emoji: string } | { kind: "initial"; text: string };

/** What a card draws with no photo: the web's placePlaceholder. */
export function placeholderOf(p: Pick<CatalogPlace, "name" | "googleType">): Placeholder {
  const emoji = googleTypeEmoji(p.googleType);
  if (emoji) return { kind: "emoji", emoji };
  return { kind: "initial", text: p.name.trim().slice(0, 1).toUpperCase() || "·" };
}

/** `words` is the whole label (spoken); `word` and `pct` its two halves. */
export type CardOffer = { key: "prepay"; words: string; word: string; pct: number };

/** The card's word (MESITA-5539, the web's CARD_OFFER_WORD): "Buy Credits"
 *  in every language; "Prepay" before. The key stays `prepay`. */
const CARD_OFFER_WORD = "Buy Credits";

/** The card's one offer (MESITA-5145): "Buy Credits +N%", N the bonus of the
 *  first voucher this guest can buy here in the order Welcome → Medium →
 *  Small → Big (the server's per-guest `sell` already drops a used Welcome).
 *  Cashback is off in the MVP: no Pay box. None for a Google-only row. */
export function cardOffers(p: Pick<CatalogPlace, "offers" | "googleOnly">): CardOffer[] {
  const offers = p.googleOnly ? null : p.offers;
  if (!offers) return [];
  const prepay = prepayPreviewPct(offers);
  return prepay > 0 ? [{ key: "prepay", words: `${CARD_OFFER_WORD} +${prepay}%`, word: CARD_OFFER_WORD, pct: prepay }] : [];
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
    return { lat: v.lat, lng: v.lng, name: typeof v.name === "string" ? v.name : "Your location" };
  } catch {
    return null;
  }
}
