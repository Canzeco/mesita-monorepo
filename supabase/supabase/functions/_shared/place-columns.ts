// Single source of truth for the columns we SELECT off public.place_profiles.
//
// Before this file existed, every EF that read place_profiles maintained its own
// hand-typed PLACE_PROFILE_COLUMNS string and they drifted: consumer EFs were missing
// the columns added by the Place redesign (timezone, hours, description,
// menu_pdf_url, tags, the signal
// fields, etc.), so consumers literally couldn't see what businesses had just
// edited. Importing from here keeps every read in lock-step.
//
// If you add a column to place_profiles, update this file once and every reader
// gets it.

const COLUMNS: readonly string[] = [
  "id",
  "slug",
  // The one Mesita name (MESITA-2828): stored, seeded from Google at Create,
  // refined by the name door, operator-editable. Every audience reads this one.
  "name",
  // Google's own label. NOT an identity spine (google_place_id is) — it
  // changes whenever the Google listing does. Google-only write; never
  // shown, Search matches it as an alias of the Mesita name.
  "google_name",
  "category",
  // Human-friendly category copy (emoji + natural-language label),
  // derived from category via place_categories.
  "category_label",
  // Google categories: 1–3, model-inferred, the first is `category`.
  "google_types",
  "prepay_enabled",
  "payments_enabled",
  // Stored families (1–5, model-inferred); the profiles view maps the Google
  // categories while none are stored (MESITA-2827).
  "family_keys",
  "price_level",
  // ISO 4217 code (default MXN). Every monetary amount on a place —
  // price ranges shown on the consumer detail page, future cover
  // charges — is denominated in this currency so the client can render
  // the right prefix ("MX$", "$", "€") without hard-coding it.
  "currency",
  "state",
  "lat",
  "lng",
  "address",
  "google_address",
  "timezone",
  "closes_at",
  "hours",
  "phone",
  // Legacy text fields. Description superseded them on the redesigned
  // Place page, but other callers and the old consumer Info view still read
  // pitch / story so we keep them in the projection.
  "pitch",
  "story",
  "description",
  // The one gallery (MESITA-2794).
  "photos",
  // The round profile picture (MESITA-3528): the owner's pick, else the cover.
  "profile_photo",
  "menu_pdf_url",
  // Optional display name for menu_pdf_url, e.g. "Dinner menu" /
  // "Wine list". Null = consumer falls back to "Full menu" copy.
  "menu_pdf_name",
  "tags",
  // Google atmosphere booleans that were true (MESITA-2255). The Profile
  // tags box. `tags` stays the dormant Mesita catalog and is not that box.
  "google_tags",
  // Channel URLs.
  "website_url",
  "instagram_url",
  "facebook_url",
  "whatsapp_url",
  "opentable_url",
  "uber_eats_url",
  "google_maps_url",
  // Read-only signal columns — populated by enrichment, never by the
  // business. Shown on the Place page's Signals section and on consumer
  // surfaces that compare place_profiles.
  "google_stars_overall",
  "google_review_count",
  "foursquare_place_id",
  "foursquare_url",
  "foursquare_popularity",
  "foursquare_popularity_at",
  "instagram_followers_count",
  "facebook_followers",
  // Complete-place profile (migration 0039). Scalars + JSONB filled by the
  // one-run enricher; all nullable.
  "zone",
  "city",
  // Generic product payload. Menus live under products.menu.
  "products",
  "google_reviews",
  "source_sync",
  "menus",
  "popular_times",
  // Foursquare's busiest hours (MESITA-5287): the profiles view's copy of
  // place_profiles.foursquare_details.hours_popular, read by Peak.
  "peak_hours",
  // THE Enriched fact (MESITA-2154): set by the contents stage when an
  // Enrich run completes, never by Create. `isPlaceEnriched` reads it.
  "enriched_at",
  // Premier (MESITA-2925, was Boost MESITA-2789): the paid tier its
  // backers' live subscriptions buy together, 0 · 1 · 2 (none · 2X · 5X;
  // 10X retired, MESITA-3041), derived by trigger. A place is Premier at 1 or
  // more; the Area score multiplies it by 2 · 3 (MESITA-5150), and cards and pins say
  // Premier 2X · 5X. `places.selected` is read by no one since MESITA-2925.
  "boost_tier",
  // Profile lifecycle (places.content_state: generating | ready | failed).
  // Create saves 'ready' (the profile can be shown — NOT enriched); an
  // Enrich run holds 'generating' for the FULL pipeline
  // (research → analysis → contents) and contents lands 'ready' again.
  // Public-safe — lets consumer surfaces show "(Enriching)" until done.
  "content_state",
  // Consumer Requests count. Progress toward Crenup enrichRequestThreshold.
  // Requested is derived (count > 0 and enriched_at null).
  "request_count",
  // Description/Actions (Enricher step 7) — the guest Reserve CTA.
  "reservations_enabled",
  "created_at",
];

// Consumer reads — used by every public/consumer-facing EF. No `updated_at`
// because consumers don't need to see when the business last touched a row.
export const PLACE_PUBLIC_COLUMNS = COLUMNS.join(", ");

// The four enrichment-filled jsonb columns a LIST of place_profiles never needs —
// each is priced for one place read (a detail page), not N per request.
// place-columns.test.ts (MESITA-1247 guard test 7 / MESITA-1283) proves a row
// stripped of these stays under the 50KB card budget even worst-case-stuffed.
const PLACE_CARD_EXCLUDED_COLUMNS = new Set([
  "products",
  "google_reviews",
  "menus",
  "popular_times",
]);

// The real card projection: every public column EXCEPT the four heavy
// jsonb ones — not a hand-picked subset. Any consumer surface returning
// MORE THAN ONE place per request (list, search, the Feed) should
// select this, not PLACE_PUBLIC_COLUMNS; a single-place detail read
// (consumer-web-get-place) still wants the full projection, heavy columns
// included.
export const PLACE_CARD_COLUMNS_ARRAY: readonly string[] = COLUMNS.filter(
  (c) => !PLACE_CARD_EXCLUDED_COLUMNS.has(c),
);
export const PLACE_CARD_COLUMNS = PLACE_CARD_COLUMNS_ARRAY.join(", ");

// Reservation routing — which contact the rail reaches the place on
// (MESITA-1208; typed columns since routing left the products jsonb).
// BUSINESS-ONLY on purpose: a consumer never dials the place itself, so the
// selected endpoint stays out of the public payload even though it is usually
// just a copy of the already-public place_profiles.phone.
const ROUTING_COLUMNS: readonly string[] = [
  "reservation_channel",
  "reservation_target",
];

// Operating (MESITA-1239) — what Google says about the business itself.
//
// BUSINESS-ONLY on purpose, for the same reason as the routing columns above:
// this is an OPERATOR fact, and its product consequence is deliberately
// undecided. Flag, never withhold — putting it in the public payload invites a
// consumer surface to gate on a third-party signal, which is precisely the
// auto-unlisting the issue argued against. Listed stays the visibility gate.
const OPERATING_COLUMNS: readonly string[] = [
  "business_state",
  "business_state_at",
];

// Admin place profile select list — includes `updated_at` for save affordances,
// routing columns Single Place edits, and Operating facts the State box renders.
export const PLACE_PROFILE_COLUMNS = [
  ...COLUMNS,
  ...ROUTING_COLUMNS,
  ...OPERATING_COLUMNS,
  "updated_at",
].join(", ");
