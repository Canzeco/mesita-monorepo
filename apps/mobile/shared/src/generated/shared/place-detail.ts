// The rich place shape the detail screen renders. `placeRowToDetail`
// (place-to-detail.ts) maps a consumer-place-get row onto
// it; every field is null-safe on the adapter side, so the view never guards
// against a missing column — an empty list simply hides its box.

import type { Capabilities } from "./capabilities";
import type { SpecialVoucherKey, StandardVoucherKey, VoucherReason } from "./money-state";

/** The vouchers a place can switch on (MESITA-3296). */
export const VOUCHER_KEYS = ["voucher_200", "voucher_1000", "voucher_5000"] as const;
export type VoucherKey = (typeof VOUCHER_KEYS)[number];

/** One catalog line as the server prices it (MESITA-3303). The client shows
 *  these numbers and never adds them. `price_cents` is required: no client
 *  works a price out of a key name (MESITA-5134: voucher_200 sells MX$100,
 *  voucher_5000 MX$10,000), and the buy sends it back as `expected_cents`. */
export type VoucherCatalogLine = {
  price_cents: number;
  bonus_cents: number;
  /** Price plus bonus: the credit the guest ends up with. */
  credit_cents: number;
  available_after_sec: number;
  /** MESITA-5145: the paid part is credit at once; the bonus lands this many
   *  seconds after the purchase settles (3 hours). Absent on an older read:
   *  callers read 3 hours (offers.ts bonusAfterSec). */
  bonus_after_sec?: number;
};

/** One Special voucher as the server lists it (MESITA-7727, the server's
 *  SpecialOfferRow): the catalog line, how many whole vouchers the place can
 *  still sell (`left_count`; null when the server could not count), whether
 *  it is on sale now and why not, and how many this guest may buy (0 or 1: a
 *  Special voucher is bought one at a time, alone). */
export type SpecialOfferRow = VoucherCatalogLine & {
  voucher: SpecialVoucherKey;
  left_count: number | null;
  on_sale: boolean;
  /** A voucher reason, or `sold_out`; null when on sale. Never shown as is. */
  reason: string | null;
  max_qty: number;
};

/** The guest's credit at this place (consumer-vouchers-list). */
export type PlaceBalance = {
  available_cents: number;
  pending_cents: number;
  held_cents: number;
  spendable_cents: number;
  /** When the next pending credit turns spendable (MESITA-4224); null with
   *  nothing pending, absent on an older read. */
  next_ready_at?: string | null;
};

export type PlaceMoney = {
  /** Stripe lets the place's account take payments. */
  charges_enabled: boolean;
  /** The green Mesita Payments mark, the server's (moneyState, MESITA-3408). */
  mesita_pay: boolean;
  /** Loyalty Cards is On here (MESITA-3589); older reads lack it. */
  loyalty_cards?: boolean;
  /** Cash Payments is On here (the switch and the place code; MESITA-3589). */
  cash?: boolean;
  vouchers: Record<VoucherKey, boolean>;
  /** Stripe is in test mode: the TestBand shows, no real money moves. */
  test_mode: boolean;
  /** Lowercase ISO 4217 ("mxn"). */
  currency: string;
  /** The vouchers a guest can buy here now (MESITA-3303). */
  sell: VoucherKey[];
  /** MESITA-5134: the server's one flag for Prepay (offers on, Stripe
   *  charging, under the credits limit). False hides every Prepay row;
   *  absent (an older read) leaves `sell` to decide. */
  vouchers_on_sale?: boolean;
  /** Why vouchers_on_sale is false; `limit` (the place sold all its credit)
   *  keeps the rows on show, each Sold out (MESITA-5300); `no_line` (no
   *  approved credit line: it cannot issue credit yet) is never Sold out
   *  (MESITA-5744). */
  vouchers_paused?: "off" | "stripe" | "paused" | "no_line" | "limit" | null;
  /** MESITA-5300: each voucher under the place's Credits Limit, whether it
   *  fits and how many fit; absent or null when unknown. No "few" since
   *  MESITA-5583 (an older answer's "few" reads as plenty). */
  stock?: Partial<Record<VoucherKey, { state: "plenty" | "sold_out"; max_qty: number }>> | null;
  /** MESITA-5583 (Genesis B4): the credit the place can still issue and its
   *  limit, centavos of `currency`; null when the server could not read it,
   *  absent on older reads. */
  place_credit?: { available_cents: number; limit_cents: number } | null;
  /** MESITA-7247: what the signed-in guest holds here and the most they may
   *  hold (10 Big vouchers); null signed out, absent on older reads. */
  guest_credit?: { held_cents: number; limit_cents: number } | null;
  /** Every other voucher and why. */
  unavailable: Partial<Record<VoucherKey, VoucherReason>>;
  catalog: Partial<Record<VoucherKey, VoucherCatalogLine>>;
  /** The signed-in guest's credit here; null when signed out or unknown. */
  balance: PlaceBalance | null;
  /** MESITA-4698: the place's cashback lines; null where Loyalty Cards is Off
   *  (no cashback is earned there), absent on older reads. */
  cashback?: PlaceCashback | null;
  /** MESITA-5158: Admin › Offers' preview order (the four voucher keys);
   *  absent reads the fixed order (previewVoucherOf). */
  preview_order?: StandardVoucherKey[];
  /** MESITA-5655: the no-refund statement and the invoice line, each in
   *  English and Spanish, from money_config.checkout_copy (Admin › Offers);
   *  Buy Credits prints them in the guest's language (checkoutLines). A line
   *  or language the answer lacks (an older read) is absent. */
  checkout_copy?: Partial<Record<"no_refund" | "invoice", Partial<Record<"en" | "es", string>>>>;
  /** MESITA-7727: the place's Special vouchers. Present only when the read
   *  asked for them (`special: true`) and the server's gate is on; absent
   *  everywhere else, and then nothing Special is drawn. It never enters
   *  `sell`, `catalog` or `stock`. */
  special?: { offers: SpecialOfferRow[] };
};

/** MESITA-4698: a paid bill's cashback here. Rates in basis points (0 = Off).
 *  ONE RATE SINCE MESITA-5124: `returning_bps`, every bill, and
 *  `line` is "returning".
 *  `line` is the one this guest's next bill falls in (null signed out); the
 *  server decides it. */
export type PlaceCashback = {
  returning_bps: number;
  line: "returning" | null;
};

/** The Catalog's score for one place, the server's numbers (MESITA-2379):
 *  Proximity × Popularity × Premier = Final. null is "n/a", never 0. */
export type PlaceScore = {
  proximity: number | null;
  distance_km: number | null;
  popularity: number | null;
  /** Premier's tier number (2 · 5), else 1. */
  premier: number;
  /** Timing's multiplier and its x, how usable the place is over the next
   *  10 hours (MESITA-5253). Absent from an older EF; x null = no hours. */
  timing?: number;
  timing_x?: number | null;
  final: number;
};

export type PlaceDetail = {
  /** The products Mesita has switched on (MESITA-7700), from
   *  consumer-place-get. Absent (an older read, admin's preview): each at its
   *  default (capabilities.ts). Read it through `capabilityOn`. */
  capabilities?: Capabilities;
  /** Reserve: the Reservations switch on AND a number to call (MESITA-3622). */
  reservations_enabled?: boolean;
  /** Would the server take a booking here (consumer-place-get)? Absent on a
   *  read that does not say; the switch alone then answers. */
  reservable?: boolean | null;
  /** May this viewer buy an Upgrade here (MESITA-5694)? The server's
   *  answer, true for every viewer (MESITA-6931). It never hides the
   *  Upgrade page (MESITA-7221). */
  can_upgrade?: boolean;
  /** Does this place take bids (MESITA-6568)? The server's answer: true only
   *  with the `bids` flag on and the place taking bids (place_settings.bids).
   *  Absent (an older EF, a Google-only card) or false hides Bid. True is
   *  NOT enough to draw a Bid button (MESITA-7775): a bid also needs Stripe
   *  charging, a signed Merchant account and a bid left, which only the bids
   *  read (consumer-bids-list) knows. */
  bids?: boolean;
  /** The bonus a bid starts at, in whole percent (MESITA-7659), sent only
   *  where `bids` is true: the percent on Buy Credits' Bid choice, drawn where
   *  the bids read lists the place. Absent: none. */
  bid_pct?: number;
  /** The money products the place has on (MESITA-3299): the owner's switches
   *  (Business › Payments) and whether its Stripe account can charge. The
   *  Vouchers tab reads it. Absent on a Google-only card and on older EFs. */
  money?: PlaceMoney;
  // Stable identifier — matches public.places.id once the real fetch lands.
  // Used as the key in the localStorage saved-places store, share URLs, and
  // any future per-place persistence.
  id: string;
  // 1. Summary
  name: string;
  category: string;
  /** The category's own emoji (MESITA-2813), drawn on the place screen's
   *  category fact; null when Google's table has none. */
  category_emoji?: string | null;
  price_level: 1 | 2 | 3 | 4 | null;
  // The place's own per-person numeric range (e.g. "MX$200–300"), or ""
  // when it has none. Quick-view surfaces (swipe / catalog / map) render
  // price_level as $-symbols; the place detail chip renders this and falls
  // back to a range derived from price_level when it is empty.
  price_range: string;
  // ISO 4217 code mirroring public.places.currency (default MXN).
  // Carried through so future surfaces can render dynamic prefixes
  // without parsing price_range.
  currency: string;
  distance_km: number;
  /** null = unknown (no hours, or no timezone and no word from Google). */
  open_now: boolean | null;
  opens_at: string;
  closes_at: string;
  timezone: string;
  city: string;
  address: string;
  // Coordinates from public.places — used for Uber / Maps deep links.
  // Null when the place row has no geo yet (enrichment still pending).
  lat: number | null;
  lng: number | null;
  zone: string;
  /** Relative "Created · …" source (from places.created_at). */
  created_label: string;
  /** Relative "Updated · …" source (enriched_at ?? created_at). */
  updated_label: string;
  /** Alias of updated_label — kept for lean Place / overview callers. */
  last_updated_label: string;
  /** Viewable profile (content_state ready). Ugly Create profiles are ready. */
  is_profile_ready: boolean;
  /** Enricher finished (`places.enriched_at`). False → Enrich vote tab. */
  is_enriched: boolean;
  /** Mesita Premier (MESITA-2925, the paid tier since MESITA-2789):
   *  `places.boost_tier`, 0 none · 1 Pro · 2 Max. Above 0 the place
   *  wears "Premier". Absent on callers that never read it. */
  boost_tier?: number;
  /** Consumer vote count. Progress toward the Crenup threshold. */
  request_count: number;
  request_threshold: number;
  /** This consumer already voted on this place. */
  requested: boolean;

  // 2. Media
  photos: string[];
  /** The round profile picture (MESITA-3528): the owner's pick, else the
   *  cover. Null with no photo at all. */
  profilePhoto: string | null;

  // Mesita tags, else Google atmosphere chips (MESITA-2792). Empty hides the box.
  tags: Array<{
    slug: string;
    label: string;
    facet: string;
  }>;

  /** Overview's Families box (Pato, MESITA-2924), above Tags: the
   *  place's families as the EF names them, in family order. Empty hides the
   *  box (an older EF sends none). */
  families: Array<{ key: string; label: string; emoji: string }>;

  /** Overview's Stats box (MESITA-2866): how many times this place's card was
   *  seen (MESITA-8117: views, never opens) and how many members liked it.
   *  No `views` when it could not be read or is below the likes: Likes alone.
   *  Absent when the payload carries no counts (admin Preview): no box. */
  profile_stats?: { views?: number; saved: number };

  /** Overview's Score box (MESITA-3319), under Stats: the server's ranking
   *  breakdown for this guest's location, as the consumer read it from
   *  consumer-catalog-list for this one place. Absent or null (no
   *  location, no answer, admin Preview): no box. The client prints, never
   *  computes. */
  score?: PlaceScore | null;

  // 3. External reputation — the three outside channels the summary reads.
  // Google carries a rating and a count; Facebook and Instagram carry reach.
  google: { rating: number | null; count: number | null };
  facebook: { followers: number | null };
  instagram: { followers: number | null };

  // 4. Google reviews — ANONYMOUS (Pato, MESITA-2916: "don't mention the
  // names, just mention the stars and the comments"). No author, no
  // avatar, no reviewer photo: the shape has no field that could draw one.
  google_reviews: Array<{
    rating: number;
    quote: string;
    date: string;
  }>;

  // 5. Menus (stored under `products`) — for restaurants the menu lives
  // under products.menu. `url` is the Storage public URL or Drive share link;
  // `kind` drives the in-app viewer (image / PDF / Drive preview).
  products: {
    menu: Array<{
      name: string;
      url: string;
      kind: "image" | "pdf" | "drive";
      pages: number | null;
      updated_label: string;
      /** Headline facts. Null when the place has not estimated them. */
      nutrition: {
        kcal: number;
        proteinG: number;
        carbsG: number;
        fatG: number;
      } | null;
    }>;
  };

  // 6. Long description — English (Mesita core). Spanish TMS later.
  long_description: string;

  // Hours / popular times
  /** The weekly `hours` as stored, so the open line can be recomputed live
   *  (MESITA-6167); absent on a shape built without it. */
  hours?: unknown;
  hours_table: Array<{
    day: string;
    range: string;
  }>;
  popular_times: Array<{
    day: string;
    range: string;
    bars: number[];
  }>;

  channels: {
    website_url?: string;
    whatsapp_url?: string;
    instagram_url?: string;
    facebook_url?: string;
  };
  reservations: {
    opentable_url?: string;
    uber_eats_url?: string;
  };
  reviews_maps: {
    google_maps_url?: string;
    /** Google's write-review form for this place, from google_place_id
     *  (MESITA-2916). The stored maps URL is a `?cid=` link and cannot open
     *  the form. Absent when the payload carries no Google id. */
    google_review_url?: string;
  };

  phone?: string;
};
