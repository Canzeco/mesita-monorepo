// Maps a public.places row (as returned by consumer-place-get, snake_case +
// JSONB) into the rich PlaceDetail shape the detail modal renders. Every
// field is null-safe: enrichment leaves many columns empty, and the UI is
// built to tolerate empties (no reviews → no reviews section, etc.).
//
// Derived / not-stored fields (distance_km, open_now, price_range) get
// sensible neutral defaults — distance is geolocation-dependent and computed
// client-side later.

import { googleTypeEmoji } from "./lib/google-type-emoji";
import { VOUCHER_KEYS, type PlaceBalance, type PlaceDetail, type PlaceMoney, type SpecialOfferRow, type VoucherKey } from "./place-detail";
import { isSpecialVoucher, type SpecialVoucherKey, type VoucherReason } from "./money-state";
import { capabilitiesFrom } from "./capabilities";
import { detectMenuKind } from "./lib/menu-url";
import { parseMenuNutrition } from "./lib/nutrition";
import { resolvePlaceCategoryName } from "./lib/place-category";
import { googleTagChips } from "./lib/google-atmosphere";
import { relativeLabel } from "./lib/format";
import { DEFAULT_CURRENCY } from "./lib/money";
import { checkoutCopyFrom } from "./lib/credits-help";
import { isReservable } from "./lib/place-profile-actions";
import type { Row } from "./place-to-detail-helpers";
import {
  arr,
  computeOpenState,
  derivePriceRange,
  hoursTable,
  num,
  obj,
  resolvePlaceDisplayName,
  str,
} from "./place-to-detail-helpers";

// Resolved tag as returned by consumer-place-get's `tags` array: only the
// place's selected tags, already ordered by sort_order. Display uses
// label_en (MESITA-963); facet drives the per-facet chip tint in the modal.
export type ResolvedTag = {
  slug: string;
  label_es: string;
  label_en: string;
  facet: string;
  sort_order: number;
};

export { googleTagLabel } from "./lib/google-atmosphere";

// consumer-place-get's `profile_stats` (MESITA-2866). Its `viewed` (opens) is
// not read: customers see views and likes (MESITA-8117). Cards seen are counted
// since 2026-12, likes since before, so an older place can hold fewer views than
// likes; that count says nothing true, and only the likes show.
function profileStats(raw: unknown): PlaceDetail["profile_stats"] {
  if (!raw || typeof raw !== "object") return undefined;
  const { views, saved } = raw as Record<string, unknown>;
  if (typeof saved !== "number" || !Number.isFinite(saved)) return undefined;
  const likes = Math.max(0, saved);
  return typeof views === "number" && Number.isFinite(views) && views >= likes
    ? { views, saved: likes }
    : { saved: likes };
}

// consumer-place-get's and consumer-vouchers-list' `money`
// (MESITA-3299, selling since MESITA-3303): the owner's switches, the
// account's state, what is for sale and why the rest is not, the catalog and
// the caller's credit. Any missing flag reads as off; no object reads as
// absent; a catalog line with a bad number is dropped.
/** The money currency of an answer that names none (lowercase ISO 4217). */
const DEFAULT_MONEY_CURRENCY = "mxn";
/** Requests that list a place when the row carries no threshold. */
const DEFAULT_REQUEST_THRESHOLD = 5;
/** Every VoucherReason, for filtering what the server sends (Record keeps it exhaustive). */
const VOUCHER_REASON_SET: Record<VoucherReason, true> = {
  off: true,
  needs_account: true,
  needs_loyalty_cards: true,
  not_yet: true,
  needs_card_payments: true,
  needs_instagram: true,
  paused: true,
};
const isVoucherReason = (x: unknown): x is VoucherReason => typeof x === "string" && Object.hasOwn(VOUCHER_REASON_SET, x);

export function placeMoneyFrom(raw: unknown): PlaceDetail["money"] {
  if (!raw || typeof raw !== "object") return undefined;
  const m = raw as Record<string, unknown>;
  const v = (m.vouchers && typeof m.vouchers === "object" ? m.vouchers : {}) as Record<string, unknown>;
  const vouchers = {} as Record<VoucherKey, boolean>;
  for (const k of VOUCHER_KEYS) vouchers[k] = v[k] === true;
  const isKey = (x: unknown): x is VoucherKey => typeof x === "string" && (VOUCHER_KEYS as readonly string[]).includes(x);
  const sell = Array.isArray(m.sell) ? m.sell.filter(isKey) : [];
  // MESITA-5134: the server's Prepay flag; anything but a boolean is absent.
  const vouchersOnSale = typeof m.vouchers_on_sale === "boolean" ? m.vouchers_on_sale : undefined;
  // MESITA-5158: the preview order, the known keys only; anything else is absent.
  const previewOrder = Array.isArray(m.preview_order) ? m.preview_order.filter(isKey) : undefined;
  // MESITA-5300: why Prepay is off, and each voucher's stock; anything else is absent.
  const paused = ["off", "stripe", "paused", "no_line", "limit"].includes(String(m.vouchers_paused)) ? (m.vouchers_paused as PlaceMoney["vouchers_paused"]) : undefined;
  const st = m.stock && typeof m.stock === "object" ? (m.stock as Record<string, unknown>) : null;
  const stock: PlaceMoney["stock"] = st ? {} : undefined;
  if (st && stock) {
    for (const k of VOUCHER_KEYS) {
      const e = st[k] as { state?: unknown; max_qty?: unknown } | undefined;
      // "few" left the answer with MESITA-5583; one from a server still deploying reads as plenty.
      if (e && (e.state === "plenty" || e.state === "few" || e.state === "sold_out") && typeof e.max_qty === "number" && Number.isFinite(e.max_qty)) {
        stock[k] = { state: e.state === "sold_out" ? "sold_out" : "plenty", max_qty: Math.max(0, Math.floor(e.max_qty)) };
      }
    }
  }
  // MESITA-5583: the place's credit, two whole non-negative numbers or nothing.
  const pc = m.place_credit && typeof m.place_credit === "object" ? (m.place_credit as Record<string, unknown>) : null;
  const cents = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x >= 0 ? x : null);
  const pcAvailable = pc ? cents(pc.available_cents) : null;
  const pcLimit = pc ? cents(pc.limit_cents) : null;
  const placeCredit: PlaceMoney["place_credit"] =
    pcAvailable !== null && pcLimit !== null ? { available_cents: Math.min(pcAvailable, pcLimit), limit_cents: pcLimit } : m.place_credit === null ? null : undefined;
  // MESITA-7247: the guest's own limit here, two whole numbers or nothing.
  const gc = m.guest_credit && typeof m.guest_credit === "object" ? (m.guest_credit as Record<string, unknown>) : null;
  const gcHeld = gc ? cents(gc.held_cents) : null;
  const gcLimit = gc ? cents(gc.limit_cents) : null;
  const guestCredit: PlaceMoney["guest_credit"] = gcHeld !== null && gcLimit !== null ? { held_cents: gcHeld, limit_cents: gcLimit } : undefined;
  // MESITA-5655: the two legal lines; absent when the answer has none.
  const checkoutCopy = checkoutCopyFrom(m.checkout_copy);
  const unavailable: PlaceMoney["unavailable"] = {};
  const u = (m.unavailable && typeof m.unavailable === "object" ? m.unavailable : {}) as Record<string, unknown>;
  for (const k of VOUCHER_KEYS) if (isVoucherReason(u[k])) unavailable[k] = u[k] as VoucherReason;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const catalog: PlaceMoney["catalog"] = {};
  const c = (m.catalog && typeof m.catalog === "object" ? m.catalog : {}) as Record<string, unknown>;
  for (const k of VOUCHER_KEYS) {
    const line = c[k];
    if (!line || typeof line !== "object") continue;
    const l = line as Record<string, unknown>;
    const price = cents(l.price_cents);
    const bonus = cents(l.bonus_cents);
    const credit = cents(l.credit_cents);
    const after = n(l.available_after_sec);
    if (price === null || bonus === null || credit === null || after === null) continue;
    catalog[k] = { price_cents: price, bonus_cents: bonus, credit_cents: credit, available_after_sec: after };
  }
  // MESITA-7727: the Special rows, only the known keys with whole amounts; a
  // bad row is dropped, and an answer without the block has none.
  const sp = m.special && typeof m.special === "object" ? (m.special as Record<string, unknown>).offers : null;
  const specialOffers: SpecialOfferRow[] = [];
  for (const raw of Array.isArray(sp) ? sp : []) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const key = r.voucher;
    const price = cents(r.price_cents);
    const bonus = cents(r.bonus_cents);
    const credit = cents(r.credit_cents);
    const after = n(r.available_after_sec);
    if (!isSpecialVoucher(typeof key === "string" ? key : null) || specialOffers.some((o) => o.voucher === key)) continue;
    if (price === null || bonus === null || credit === null || after === null) continue;
    const bonusAfter = n(r.bonus_after_sec);
    specialOffers.push({
      voucher: key as SpecialVoucherKey,
      price_cents: price,
      bonus_cents: bonus,
      credit_cents: credit,
      available_after_sec: after,
      ...(bonusAfter !== null ? { bonus_after_sec: bonusAfter } : {}),
      left_count: cents(r.left_count),
      on_sale: r.on_sale === true,
      reason: typeof r.reason === "string" ? r.reason : null,
      max_qty: Math.min(1, cents(r.max_qty) ?? 0),
    });
  }
  const b = m.balance && typeof m.balance === "object" ? (m.balance as Record<string, unknown>) : null;
  const balance: PlaceBalance | null = b
    ? {
        available_cents: n(b.available_cents) ?? 0,
        pending_cents: n(b.pending_cents) ?? 0,
        held_cents: n(b.held_cents) ?? 0,
        spendable_cents: n(b.spendable_cents) ?? 0,
        // MESITA-4224: the Offers page's "ready 6:40 pm"; a bad value is no time.
        next_ready_at: typeof b.next_ready_at === "string" && !Number.isNaN(Date.parse(b.next_ready_at)) ? b.next_ready_at : null,
      }
    : null;
  // MESITA-4698: the cashback lines, null where none is earned.
  const cb = m.cashback && typeof m.cashback === "object" ? (m.cashback as Record<string, unknown>) : null;
  const cashback: PlaceMoney["cashback"] =
    cb && n(cb.returning_bps) !== null
      ? {
          returning_bps: n(cb.returning_bps)!,
          line: cb.line === "returning" ? cb.line : null,
        }
      : m.cashback === null
        ? null
        : undefined;
  return {
    ...(cashback !== undefined ? { cashback } : {}),
    charges_enabled: m.charges_enabled === true,
    // An older EF answer has no mark: fall back to the old rule, never drop it.
    mesita_pay: typeof m.mesita_pay === "boolean" ? m.mesita_pay : m.charges_enabled === true,
    // The place's own switches (MESITA-3589); absent on older reads.
    ...(typeof m.loyalty_cards === "boolean" ? { loyalty_cards: m.loyalty_cards } : {}),
    ...(typeof m.cash === "boolean" ? { cash: m.cash } : {}),
    vouchers,
    test_mode: m.test_mode === true,
    currency: typeof m.currency === "string" ? m.currency : DEFAULT_MONEY_CURRENCY,
    sell,
    ...(vouchersOnSale !== undefined ? { vouchers_on_sale: vouchersOnSale } : {}),
    ...(previewOrder && previewOrder.length > 0 ? { preview_order: previewOrder } : {}),
    ...(paused !== undefined ? { vouchers_paused: paused } : {}),
    ...(stock !== undefined ? { stock } : {}),
    ...(placeCredit !== undefined ? { place_credit: placeCredit } : {}),
    ...(guestCredit !== undefined ? { guest_credit: guestCredit } : {}),
    ...(checkoutCopy ? { checkout_copy: checkoutCopy } : {}),
    unavailable,
    catalog,
    balance,
    ...(specialOffers.length > 0 ? { special: { offers: specialOffers } } : {}),
  };
}

// Google's documented write-review link (MESITA-2916).
function googleReviewUrl(placeId: string | undefined): string | undefined {
  if (!placeId) return undefined;
  return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`;
}

// The Tags box (MESITA-2792): Mesita's own tags when the place has any,
// otherwise Google's atmosphere chips (MESITA-2255). Mesita tags are inferred
// on Create and every Enrich (MESITA-2790) and carry the vibe Google lacks
// (Casual, Healthy, Dancing); Google's list stays the floor so a place with
// no Mesita tags yet still shows its facts.
function profileTagChips(
  catalogTags: ResolvedTag[] | undefined,
  googleTags: unknown,
): PlaceDetail["tags"] {
  const mesita = (catalogTags ?? [])
    .filter((t) => typeof t?.label_en === "string" && t.label_en.trim() !== "")
    .map((t) => ({ slug: t.slug, label: t.label_en, facet: t.facet }));
  return mesita.length > 0 ? mesita : googleTagChips(googleTags);
}

export function placeRowToDetail(row: Row, catalogTags?: ResolvedTag[]): PlaceDetail {
  const categoryName =
    resolvePlaceCategoryName({
      categoryLabel: str(row.category_label),
      category: str(row.category),
    }) ?? "Place";
  const currency = str(row.currency) ?? DEFAULT_CURRENCY;
  // No stored level, no price (MESITA-2860): a default of 2 printed
  // "MX$200–300 per person" for places Google never priced.
  const level = num(row.price_level);
  const priceLevel =
    level != null && level >= 1 && level <= 4
      ? (Math.round(level) as 1 | 2 | 3 | 4)
      : null;

  // Like profile_photo, a gallery entry is an https string or it is dropped.
  const photos = arr<unknown>(row.photos).filter((p): p is string => typeof p === "string" && p.startsWith("https://"));
  const openState = computeOpenState(row.hours, str(row.timezone));
  // Dates box: Created from created_at; Updated from enrichment (falls back
  // to creation). last_updated_label stays an alias for lean Place / overview.
  const createdLabel = relativeLabel(str(row.created_at)) ?? "recently";
  const updatedLabel =
    relativeLabel(str(row.enriched_at) ?? str(row.created_at)) ?? "recently";

  return {
    // MESITA-7700: only when the read says; absent keeps the defaults.
    ...(row.capabilities && typeof row.capabilities === "object" ? { capabilities: capabilitiesFrom(row.capabilities) } : {}),
    reservations_enabled: isReservable(row),
    ...(typeof row.can_upgrade === "boolean" ? { can_upgrade: row.can_upgrade } : {}),
    ...(typeof row.bids === "boolean" ? { bids: row.bids } : {}),
    ...(row.bids === true && typeof row.bid_pct === "number" && row.bid_pct > 0 ? { bid_pct: row.bid_pct } : {}),
    id: str(row.id) ?? str(row.slug) ?? "",
    name: resolvePlaceDisplayName(row),
    category: categoryName,
    category_emoji: googleTypeEmoji(str(row.category)),
    price_level: priceLevel,
    price_range: derivePriceRange(row),
    currency,
    distance_km: 0,
    // Without stored hours or a timezone, a Google-only draft still carries
    // Google's own open-now (MESITA-2313); otherwise unknown stays null.
    open_now: openState.open_now ??
      (typeof row.open_now === "boolean" ? row.open_now : null),
    opens_at: openState.opens_at,
    // A known state with no closing time is a 24 h place: the raw column would
    // print a time it does not have.
    closes_at: openState.open_now === true
      ? openState.closes_at
      : openState.closes_at || (str(row.closes_at) ?? ""),
    timezone: str(row.timezone) ?? "",
    city: str(row.city) ?? "",
    address: str(row.address) ?? "",
    lat: num(row.lat) ?? null,
    lng: num(row.lng) ?? null,
    zone: str(row.zone) ?? "",
    created_label: createdLabel,
    updated_label: updatedLabel,
    last_updated_label: updatedLabel,
    is_profile_ready: row.is_profile_ready === true ||
      row.content_state === "ready",
    is_enriched: row.is_enriched === true ||
      (typeof row.enriched_at === "string" && row.enriched_at.trim() !== ""),
    boost_tier: num(row.boost_tier) ?? 0,
    money: placeMoneyFrom(row.money),
    request_count: num(row.request_count) ?? 0,
    request_threshold: num(row.request_threshold) ?? DEFAULT_REQUEST_THRESHOLD,
    requested: row.requested === true,

    photos,
    profilePhoto:
      typeof row.profile_photo === "string" && row.profile_photo.startsWith("https://")
        ? row.profile_photo
        : photos[0] ?? null,

    tags: profileTagChips(catalogTags, row.google_tags),
    families: familyChips(row.families),
    profile_stats: profileStats(row.profile_stats),

    google: {
      rating: num(row.google_stars_overall) ?? null,
      count: num(row.google_review_count) ?? null,
    },
    facebook: { followers: num(row.facebook_followers) ?? null },
    instagram: { followers: num(row.instagram_followers_count) ?? null },

    // The Enricher (Render, via internal-enricher-place-write) stores each review as
    // { author, rating, text, published } — map those onto the detail shape
    // (quote/date) and keep the legacy keys as fallbacks. The author and any
    // photo are dropped here: guests see reviews anonymously (MESITA-2916).
    // A review with no rating is dropped, never scored 0 stars.
    google_reviews: arr<Record<string, unknown>>(row.google_reviews).flatMap(
      (r) => {
        const rating = num(r.rating);
        if (rating == null) return [];
        return [{
          rating,
          quote: str(r.text) ?? str(r.quote) ?? "",
          date: str(r.published) ?? str(r.date) ?? "",
        }];
      },
    ),

    products: {
      menu: (() => {
        const menuItems = arr<Record<string, unknown>>(obj(row.products).menu);
        const legacyMenus = arr<Record<string, unknown>>(row.menus);
        const source = menuItems.length > 0 ? menuItems : legacyMenus;
        const fromJson = source
          .map((m) => {
            const url = str(m.url) ?? str(m.pdf_url) ?? str(m.source_url) ?? "";
            if (!url) return null;
            const kind = detectMenuKind(url);
            const itemPages = arr(m.items).length;
            const pages =
              typeof m.pages === "number" && Number.isFinite(m.pages)
                ? Math.max(0, Math.round(m.pages))
                : kind === "image"
                  ? Math.max(1, itemPages || 1)
                  : itemPages > 0
                    ? itemPages
                    : null;
            return {
              name: str(m.name) ?? "Menu",
              url,
              kind,
              pages,
              updated_label: str(m.updated_label) ?? "",
              nutrition: parseMenuNutrition(m.nutrition),
            };
          })
          .filter((m): m is NonNullable<typeof m> => m != null);

        if (fromJson.length > 0) return fromJson;

        // Legacy single-slot columns (pre-products.menu).
        const legacyUrl = str(row.menu_pdf_url);
        if (!legacyUrl) return [];
        const kind = detectMenuKind(legacyUrl);
        return [
          {
            name: str(row.menu_pdf_name) ?? "Menu",
            url: legacyUrl,
            kind,
            pages: kind === "image" ? 1 : null,
            updated_label: "",
            nutrition: null,
          },
        ];
      })(),
    },

    long_description:
      str(row.description) ?? str(row.story) ?? str(row.pitch) ?? "",

    hours: row.hours,
    hours_table: hoursTable(row.hours),
    popular_times: arr<Record<string, unknown>>(row.popular_times).map((p) => ({
      day: str(p.day) ?? "",
      range: str(p.range) ?? "",
      bars: arr<number>(p.bars),
    })),

    channels: {
      website_url: webUrl(row.website_url),
      whatsapp_url: webUrl(row.whatsapp_url),
      instagram_url: webUrl(row.instagram_url),
      facebook_url: webUrl(row.facebook_url),
    },
    reservations: {
      opentable_url: webUrl(row.opentable_url),
      uber_eats_url: webUrl(row.uber_eats_url),
    },
    reviews_maps: {
      google_maps_url: str(row.google_maps_url),
      google_review_url: googleReviewUrl(str(row.google_place_id)),
    },

    phone: str(row.phone),
  };
}

/** A link the screen may open: http(s) only (defense in depth, MESITA-6147). */
function webUrl(v: unknown): string | undefined {
  const u = str(v);
  if (!u) return undefined;
  try {
    const { protocol } = new URL(u);
    return protocol === "https:" || protocol === "http:" ? u : undefined;
  } catch {
    return undefined;
  }
}

/** The EF's `families` (MESITA-2924), kept only when well formed. */
function familyChips(
  raw: unknown,
): Array<{ key: string; label: string; emoji: string }> {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((f) => {
    const r = (f ?? {}) as Record<string, unknown>;
    if (typeof r.key !== "string" || typeof r.label !== "string" || !r.label) {
      return [];
    }
    // Undefined is no family: an EF from before MESITA-2954 still sends it.
    if (r.key === "undefined") return [];
    const emoji = typeof r.emoji === "string" ? r.emoji : "";
    return [{ key: r.key, label: r.label, emoji }];
  });
}
