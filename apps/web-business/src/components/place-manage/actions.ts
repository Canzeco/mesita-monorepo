"use server";

import { efInvoke } from "@/lib/supabase-ef";
import { type OnboardingState, readOnboarding } from "@/lib/onboarding";
import { type CreditDecision, readCreditDecision } from "@/lib/credit-lines";

// ════════════════════════════════════════════════════════════════════════
// The profile editor's two server actions (MESITA-3103). The editor moved
// here from web-admin's Single Place; it reads and saves through the
// Business app's own doors: business-place-get and business-place-update.
// Both ask the server who the caller is to the place (a live owner
// row, or a super-admin) before anything else: the EF name is the ACL, and
// the place gate is place-access.
// ════════════════════════════════════════════════════════════════════════

/** Why Enrich stopped where it did (staff-only payload). */
type CrenupBlock = { at: number; reason?: string | null } | null;
/** A menu item's nutrition, as Enrich stores it. */
type MenuNutrition = Record<string, unknown>;

type PlaceRole = "owner" | "editor" | "viewer" | "superadmin";

type Result<T> =
  | { ok: true; data: T }
  | {
    ok: false;
    error: string;
    code?: string | null;
    /** The EF's HTTP status, where a caller needs it. */
    status?: number;
  };

// ── Place load ───────────────────────────────────────────────────────────

// One menu / catalog entry under products.menu (and legacy menus).
type AdminMenuItem = {
  name?: string | null;
  url?: string | null;
  items?: unknown[] | null;
  nutrition?: MenuNutrition | null;
};

// The full place row, from business-place-get (the same read as admin).
// Typed loosely — the editor only touches the known fields below.
export type AdminPlace = {
  id: string;
  slug: string | null;
  /** The place's one name: Google's, copied from google_name (MESITA-6669). */
  name: string;
  /**
   * Google's own label. Not an identity spine (google_place_id is) — it
   * changes whenever the Google listing does. Google-only write; `name`
   * copies it.
   */
  google_name?: string | null;
  category: string | null;
  category_label: string | null;
  /** Google categories: Google's own types, primary first (MESITA-2836); Basics shows the first. */
  google_types?: unknown;
  /** Mesita Families: 1–7 (ENRICH_FIELD_LIMITS) inferred by the Description step's model (MESITA-2891),
   *  or set by hand on Basics (MESITA-2893); Undefined when none. */
  family_keys?: string[] | null;
  state: string | null;
  currency: string | null;
  price_level: number | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  zone: string | null;
  google_address: unknown;
  source_sync: unknown;
  city: string | null;
  timezone: string | null;
  description: string | null;
  phone: string | null;
  hours: Record<string, { open: string; close: string }[]> | null;
  photos: string[] | null;
  /** The round profile picture (MESITA-3528): the owner's pick, else the cover. */
  profile_photo?: string | null;
  /** The place's own pick, null while it follows the cover (MESITA-3528). */
  profile_photo_pick?: string | null;
  reservations_enabled?: boolean;
  payments_enabled?: boolean;
  /** Vision text keyed by the gallery URL. Absent until a Full run describes it. */
  photo_analysis?: Record<string, string> | null;
  /** Where each photo came from, google or instagram (MESITA-3519). */
  photo_source?: Record<string, string> | null;
  /** Staff only: the Images step's prompts in use (MESITA-3519). */
  photo_prompts?: { analysis: string; sorting: string; vision: boolean } | null;
  tags: string[] | null;
  /** Google atmosphere slugs. The Profile tags box. */
  google_tags?: string[] | null;
  website_url: string | null;
  instagram_url: string | null;
  facebook_url: string | null;
  whatsapp_url: string | null;
  google_maps_url: string | null;
  opentable_url: string | null;
  uber_eats_url: string | null;
  /** Foursquare's matched place (MESITA-4544) and its 0–1 popularity. */
  foursquare_url?: string | null;
  foursquare_popularity?: number | null;
  menu_pdf_url: string | null;
  menu_pdf_name: string | null;
  // Generic products payload — MENUS ONLY. Order + reservation routing left
  // this blob for typed columns in MESITA-1208: they are separate decisions
  // and must not share one read-modify-written cell with the menu.
  products?: { menu?: AdminMenuItem[] | null } | null;
  // How the reservation rail reaches the place: phone · whatsapp · instagram ·
  // web · none. The Reservationist only DIALS phone.
  reservation_channel?: string | null;
  reservation_target?: string | null;
  // Legacy parallel array; prefer products.menu when present.
  menus?: AdminMenuItem[] | null;
  // Reviews tab (read-only; carried on the overview place payload).
  google_stars_overall: number | null;
  google_review_count: number | null;
  google_reviews: unknown;
  instagram_followers_count: number | null;
  facebook_followers: number | null;
  /** The source resolved. False is not found, including a technical miss. */
  google_found?: boolean;
  instagram_found?: boolean;
  facebook_found?: boolean;
  created_at: string | null;
  updated_at: string | null;
  // Stamped by the Enricher's final write — THE Enriched fact (MESITA-2154;
  // Create never stamps it). Also lets the Meta box attribute updated_at to
  // the AI (≈ same instant) vs a human edit (later).
  enriched_at: string | null;
  // On-Update embeddings (MESITA-720) — human blurb + vector; super-admin
  // overview only. Tags are never part of the source text.
  embedding?: string | number[] | null;
  embedding_source_text?: string | null;
  // ── State, super-admin overview only (MESITA-1186) ───────────────────────
  // Computed by the place read (business-place-get) off _shared/places/place-state.ts — the
  // same helpers admin-places-search uses for the Single Place table, so
  // the box and the table can never disagree. Absent (undefined) means the
  // payload predates them; the box renders "?" rather than a false "no".
  /** google_place_id present — the identity spine every enrichment run needs. */
  seeded?: boolean;
  /** places.state = active — a guest can reach the place at all. */
  listed?: boolean;
  /** Derived has-demand for filters. State chip is request_count. */
  requested?: boolean;
  /** THE Enriched fact (MESITA-2154): an Enrich run completed —
   *  `enriched_at` set. Never the Crenup high-water, never content_state. */
  enriched?: boolean;
  /** Premier: the paid tier, `places.boost_tier`, 0 none · 1 Premier ·
   *  2 Max (old Max days only). Derived from the
   *  paid period covering now; never set here. Profile States shows it (MESITA-2795). */
  boost_tier?: number;
  /** Guest request count — still on the row for enrich threshold; not in admin UI. */
  request_count?: number;
  /** Basics fields the operator owns (MESITA-2829, MESITA-2893):
   *  description · tags · family_keys. Enrich skips them until the row's
   *  Reset clears the mark. */
  operator_fields?: string[];
  /** Unique members who viewed / saved (business-place-get). */
  profile_stats?: { viewed?: number; saved?: number };
  /** Votes required before Enrich starts. Settings `enrichRequestThreshold`. */
  request_threshold?: number;
  /** Operating: Google's businessStatus, verbatim (MESITA-1239). */
  business_state?: string | null;
  business_state_at?: string | null;
  /** CRENUP: how far the EIGHT-step ENRICH queue got, 0-8 (0 = seeded).
   *  Absent on a payload that
   *  predates it; the box renders "?" rather than a false 0. */
  enrich_crenup?: number;
  /** The ladder's length, from the server. */
  enrich_crenup_total?: number;
  /** Function names indexed BY FUNCTION NUMBER — labels[0] = the Created floor. */
  enrich_crenup_labels?: string[];
  /** Why the queue stopped where it did. Absent on an older payload. */
  enrich_crenup_blocked?: CrenupBlock | null;
  /** Per Enrich subfunction (1–8). Overview payload only. */
  enrich_functions?: Record<string, {
    state: "pending" | "completed" | "failed";
    at: string | null;
    detail: string | null;
  }> | null;
  /** Enricher lifecycle on the place row. Overview already carries this. */
  content_state?: string | null;
  /** Google's own id. Admin payload only — never in PLACE_PUBLIC_COLUMNS. */
  google_place_id?: string | null;
  [k: string]: unknown;
};
/** The place, the caller's role on it, and the profile vocabulary. */
export async function getPlaceAndRole(
  placeId: string,
): Promise<Result<{
  place: AdminPlace;
  isSuperAdmin: boolean;
  role: PlaceRole;
  /** The caller's own seat on the place (MESITA-7696): Mesita staff answer
   *  `superadmin` as `role` even when they own it, so what is the owner's
   *  alone (Settings › Place) reads this. */
  seat: "owner" | "editor" | "viewer" | null;
  profile: ProfileRead;
  manager: { method: string; expires_at: string; role: "owner" | "editor" | "viewer" } | null;
  /** MESITA-3384: the Stripe account charges in the server's mode; null when
   *  unknown (the read failed, or an older EF), so no nudge is drawn. */
  canSell: boolean | null;
  /** MESITA-5549: the steps before a place sells prepaid balance, as the
   *  server derived them; a step is null when its read failed. */
  onboarding: OnboardingState;
  /** MESITA-5737: the newest balance limit decision nobody who runs the place
   *  has read yet; null when there is none (or the read failed). */
  creditDecision: CreditDecision | null;
}>> {
  const r = await efInvoke<{
    place: AdminPlace | null;
    role?: PlaceRole;
    seat?: string | null;
    profile?: unknown;
    manager?: { method: string; expires_at: string; role: "owner" | "editor" | "viewer" } | null;
    can_sell?: boolean | null;
    onboarding?: Partial<OnboardingState> | null;
    credit_decision?: unknown;
  }>("business-place-get", { place_id: placeId });
  if (!r.ok) return { ok: false, error: r.error, code: r.code, status: r.status };
  const place = r.data.place ?? null;
  if (!place || place.id !== placeId) {
    return { ok: false, error: "Place not found or not loadable.", status: 404 };
  }
  const profile = readProfile(r.data.profile);
  if (!profile) {
    return { ok: false, error: "Profile read did not resolve family and category." };
  }
  return {
    ok: true,
    data: {
      place,
      isSuperAdmin: r.data.role === "superadmin",
      // Only the literal "owner" grants the owner's controls and "editor" an
      // editor's; an unknown or missing role reads as the narrowest, "viewer"
      // (MESITA-6030, MESITA-6944).
      role: r.data.role === "superadmin" || r.data.role === "owner" || r.data.role === "editor" ? r.data.role : "viewer",
      // An older server sends no seat: then the role says it, as before.
      seat: r.data.seat === "owner" || r.data.seat === "editor" || r.data.seat === "viewer" ? r.data.seat : r.data.seat === undefined && (r.data.role === "owner" || r.data.role === "editor" || r.data.role === "viewer") ? r.data.role : null,
      profile,
      manager: r.data.manager ?? null,
      canSell: typeof r.data.can_sell === "boolean" ? r.data.can_sell : null,
      onboarding: readOnboarding(r.data.onboarding),
      creditDecision: readCreditDecision(r.data.credit_decision),
    },
  };
}

// ── Place: write place fields ────────────────────────────────────────────

export async function updatePlace(
  patch: Record<string, unknown> & { id: string },
): Promise<
  Result<{
    place: AdminPlace;
    familyStored: ResolvedFamily | null;
  }>
> {
  const r = await efInvoke<{
    place: AdminPlace;
    familyStored?: unknown;
  }>("business-place-update", patch);
  if (!r.ok) {
    return {
      ok: false,
      error: r.error,
      code: r.code,
    };
  }
  return {
    ok: true,
    data: {
      place: r.data.place,
      familyStored: readResolvedFamily(r.data.familyStored),
    },
  };
}

// ── Profile vocabulary ───────────────────────────────────────────────────
// Arrives on business-place-get, the one profile read. Family and
// Category are already resolved there. The editor does not fetch them.

export type PlaceTagOption = {
  slug: string;
  label_es: string;
  label_en: string;
  facet: string;
  sort_order: number;
};

export type PlaceTagFacet = {
  slug: string;
  emoji: string;
  label_es: string;
  label_en: string;
};

export type PlaceFieldLimits = {
  placeNameMax: number;
  descriptionMax: number;
  tagsPerPlaceMax: number;
  /** Mesita families per place (MESITA-2893); the trigger refuses an eighth. */
  familiesPerPlaceMax: number;
  photosMax: number;
};

/** One of the twenty-five Mesita Families the Basics editor offers (MESITA-2893). */
export type PlaceFamilyOption = {
  slug: string;
  label: string;
  emoji: string;
  sortOrder: number;
};

export type ResolvedFamily = {
  text: string;
};

/** Everything the profile editor needs besides the place row. One read. */
export type ProfileRead = {
  /** Mesita Families: the stored 1–7 (ENRICH_FIELD_LIMITS), inferred by the Description step (MESITA-2891). */
  familyStored: ResolvedFamily;
  /** The twenty-five the operator may pick from, in catalog (day-arc) order (MESITA-2893). */
  families: PlaceFamilyOption[];
  tags: PlaceTagOption[];
  facets: PlaceTagFacet[];
  fieldLimits: PlaceFieldLimits;
};

const DEFAULT_PLACE_FIELD_LIMITS: PlaceFieldLimits = {
  placeNameMax: 80,
  descriptionMax: 2000,
  tagsPerPlaceMax: 20,
  familiesPerPlaceMax: 7,
  photosMax: 10,
};

function readPlaceFieldLimits(
  fieldLimits?: Record<string, { max: number }>,
): PlaceFieldLimits {
  return {
    placeNameMax: fieldLimits?.placeName?.max ?? DEFAULT_PLACE_FIELD_LIMITS.placeNameMax,
    descriptionMax:
      fieldLimits?.description?.max ?? DEFAULT_PLACE_FIELD_LIMITS.descriptionMax,
    tagsPerPlaceMax:
      fieldLimits?.tagsPerPlace?.max ?? DEFAULT_PLACE_FIELD_LIMITS.tagsPerPlaceMax,
    familiesPerPlaceMax:
      fieldLimits?.familiesPerPlace?.max ?? DEFAULT_PLACE_FIELD_LIMITS.familiesPerPlaceMax,
    photosMax: fieldLimits?.photos?.max ?? DEFAULT_PLACE_FIELD_LIMITS.photosMax,
  };
}

function readResolvedFamily(value: unknown): ResolvedFamily | null {
  if (!value || typeof value !== "object") return null;
  const row = value as { text?: unknown };
  if (typeof row.text !== "string" || row.text.length === 0) return null;
  return { text: row.text };
}

function readProfile(value: unknown): ProfileRead | null {
  if (!value || typeof value !== "object") return null;
  const row = value as {
    familyStored?: unknown;
    families?: unknown;
    tags?: unknown;
    facets?: unknown;
    fieldLimits?: Record<string, { max: number }>;
  };
  const familyStored = readResolvedFamily(row.familyStored);
  if (!familyStored) return null;
  if (!Array.isArray(row.tags) || !Array.isArray(row.facets)) return null;
  // The family vocabulary (MESITA-2893): a payload without it still paints;
  // the editor then offers nothing to add.
  const families: PlaceFamilyOption[] = Array.isArray(row.families)
    ? row.families.filter(
      (f): f is PlaceFamilyOption =>
        !!f && typeof f === "object" &&
        typeof (f as PlaceFamilyOption).slug === "string" &&
        typeof (f as PlaceFamilyOption).label === "string",
    )
    : [];
  return {
    familyStored,
    families,
    tags: row.tags as PlaceTagOption[],
    facets: row.facets as PlaceTagFacet[],
    fieldLimits: readPlaceFieldLimits(row.fieldLimits),
  };
}

// ════════════════════════════════════════════════════════════════════════
// Mesita staff only (MESITA-3104): the rest of the place page moved here
// from web-admin's Single Place. Each door is a business-* EF that
// refuses anyone not in super_admins; hiding the tabs is not the gate.
// ════════════════════════════════════════════════════════════════════════

type ReviewFoundFlags = { google_found?: boolean; instagram_found?: boolean; facebook_found?: boolean };

type ReviewsReloadSource = "sync" | "google" | "google_reviews" | "instagram" | "facebook";

type ReviewsReloadPayload = {
  source: ReviewsReloadSource;
  google_stars_overall: number | null;
  google_review_count: number | null;
  instagram_followers_count: number | null;
  facebook_followers: number | null;
  google_reviews?: unknown;
  lastSyncedAt?: string | null;
  source_sync?: unknown;
  sources?: { source: string; status: string; error: string | null }[];
} & Partial<ReviewFoundFlags>;

export async function reloadPlaceReviews(
  placeId: string,
  source: ReviewsReloadSource,
): Promise<Result<ReviewsReloadPayload>> {
  const r = await efInvoke<ReviewsReloadPayload>("admin-place-reviews-reload", { placeId, source });
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  return {
    ok: true,
    data: {
      source: r.data.source,
      google_stars_overall: r.data.google_stars_overall,
      google_review_count: r.data.google_review_count,
      instagram_followers_count: r.data.instagram_followers_count,
      facebook_followers: r.data.facebook_followers,
      ...explicitFound(r.data),
      ...(r.data.google_reviews !== undefined ? { google_reviews: r.data.google_reviews ?? [] } : {}),
      lastSyncedAt: r.data.lastSyncedAt ?? null,
      source_sync: r.data.source_sync,
      sources: r.data.sources,
    },
  };
}

/** A sync response omits found flags. Only a real boolean may override them. */
function explicitFound(data: {
  google_found?: unknown;
  instagram_found?: unknown;
  facebook_found?: unknown;
}): Partial<ReviewFoundFlags> {
  return {
    ...(typeof data.google_found === "boolean" ? { google_found: data.google_found } : {}),
    ...(typeof data.instagram_found === "boolean" ? { instagram_found: data.instagram_found } : {}),
    ...(typeof data.facebook_found === "boolean" ? { facebook_found: data.facebook_found } : {}),
  };
}

/** List or unlist the place on Mesita — the ONLY write path to
 *  places.state, which is what the consumer RLS policy
 *  places_select_public_visible gates every guest read on. Unlisting removes
 *  the place from browse, search, and any shared link at once.
 *  Its own admin door (admin-place-listed-set). */
export async function setPlaceListed(
  placeId: string,
  listed: boolean,
): Promise<Result<AdminPlace>> {
  const r = await efInvoke<{ place: AdminPlace; listed?: boolean }>(
    "business-place-listed-set",
    {
      placeId,
      listed,
    },
  );
  if (!r.ok) return { ok: false, error: r.error };
  // The EF returns `listed` beside `place`. Stamp it onto the row so
  // PlaceEditShell's merge cannot keep the overview's stale `listed: true`
  // after Unlist wrote `paused`.
  return {
    ok: true,
    data: { ...r.data.place, listed: r.data.listed ?? listed },
  };
}

/** Start a Rebuild of this place (business-place-enrich, MESITA-6926). */
export async function enrichPlace(placeId: string): Promise<Result<true>> {
  const r = await efInvoke<Record<string, unknown>>("business-place-enrich", { placeId });
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  return { ok: true, data: true };
}

/** Update this place's Google data (business-place-google-update,
 *  MESITA-3157): factuals, never the photos (MESITA-3931); respects pins; no Enrich. */
export async function updatePlaceGoogle(placeId: string): Promise<Result<{ updatedAt: string | null }>> {
  const r = await efInvoke<{ updatedAt?: string }>("business-place-google-update", { placeId });
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  return { ok: true, data: { updatedAt: r.data.updatedAt ?? null } };
}

/** Give this place its right Google Place ID (business-place-google-id-set,
 *  MESITA-7107): staff only; Fast Update then runs under it. */
export async function setPlaceGoogleId(placeId: string, googlePlaceId: string): Promise<Result<{ updated: boolean; updateError: string | null }>> {
  const r = await efInvoke<{ updated?: boolean; updateError?: string }>("business-place-google-id-set", { placeId, googlePlaceId });
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  return { ok: true, data: { updated: r.data.updated === true, updateError: r.data.updateError ?? null } };
}

/** Take an ID that was never this place's out of its history (the same door, MESITA-7107). */
export async function forgetPlaceGoogleId(placeId: string, googlePlaceId: string): Promise<Result<true>> {
  const r = await efInvoke<Record<string, unknown>>("business-place-google-id-set", { placeId, googlePlaceId, forget: true });
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  return { ok: true, data: true };
}

// ── Per-place Enricher inspector (admin-only) ────────────────────────────
// The place's enrichment state, for the Admin tab. Super-admin gated EF.

export type PlaceEnrichmentState = {
  content_state: string | null;
  last_enriched_at: string | null;
};

/** Profile's Photos box (MESITA-3504): store one photo for this place and get
 *  its URL. The gallery changes only when Profile saves `photos`. */
export async function uploadPlacePhoto(form: FormData): Promise<Result<{ url: string }>> {
  const r = await efInvoke<{ url: string }>("business-place-photo-upload", form);
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  return { ok: true, data: { url: r.data.url } };
}
