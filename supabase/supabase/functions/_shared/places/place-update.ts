// The body → patch whitelist behind business-place-update (MESITA-2982):
// pure, so every 400 it can answer is pinned without a database. Missing keys
// are not touched; an explicit null clears the field. The handler owns the
// gates before it (reviews_owned, id, read-only fields) and every write after.

import { json } from "../core/http.ts";
import { ENRICH_FIELD_LIMITS } from "../enrich/enrich-field-limits.ts";
import type { PlaceFamily } from "./categories.ts";
import { isOperatorField, type OperatorField } from "./operator-fields.ts";
import { type PlaceHours, sanitiseHours } from "./place-hours.ts";
import { isChannelUrl, URL_FIELDS, type UrlField } from "./place-urls.ts";
import { optString } from "../core/input.ts";
import { applyMediaUpdates } from "./place-media-update.ts";
import { readFamilyKeysBody } from "./place-families-body.ts";
import { phoneDigits } from "../core/phone.ts";


export const READ_ONLY_FIELDS = ["category", "category_label", "google_types", "google_source_types"] as const;

/** The caps a hand save obeys: Edition's settings (MESITA-6908, 6925). A
 *  missing one is the code's own cap, never above it. */
export type PlaceEditLimits = {
  galleryMax?: number;
  descriptionMax?: number;
  tagsMax?: number;
  familiesMax?: number;
};

export type UpdateBody = {
  id?: string;
  /**
   * Ignored: the name is Google's (MESITA-6669). A phone build from before
   * the field left may still send it; it is dropped, never refused.
   */
  name?: unknown;
  // Native fields (google_name, price_level, address, google_maps_url,
  // google_place_id) are Google/Enricher-owned and not editable here: the
  // whitelist below never reads them.
  hours?: PlaceHours | null;
  phone?: string | null;
  /** The gallery, hero first (MESITA-3504). */
  photos?: unknown;
  /** The profile picture (MESITA-3528): a gallery photo or upload, or null. */
  profile_photo?: unknown;
  mesita_photos?: unknown;
  // External + social channels
  website_url?: string | null;
  instagram_url?: string | null;
  facebook_url?: string | null;
  whatsapp_url?: string | null;
  opentable_url?: string | null;
  uber_eats_url?: string | null;
  // Place-redesign editable surface (Business-E=YES on the Components spec).
  description?: string | null;
  /** Mesita tags: place_tags slugs, editable since MESITA-2836. Null clears. */
  tags?: string[] | null;
  /** Mesita families: 1–7 place_families slugs, editable since MESITA-2893. Null clears. */
  family_keys?: string[] | null;
  menu_pdf_url?: string | null;
  // Optional human label paired with menu_pdf_url. Null clears.
  menu_pdf_name?: string | null;
  // Generic products payload. Menu is one subtype under products.menu.
  products?: { menu?: unknown[] | null } | null;
  /** Business › Reservations' On/Off switch: the switch alone (MESITA-3622). */
  reservations_enabled?: boolean;
  /** Ignored since MESITA-3622; older business builds still send it. */
  reservation_channel?: string;
  /** Business › Reservations' Reservations phone (MESITA-3601): the number
   *  the Reservationist dials; null = Google's (place_profiles.phone). */
  reservation_target?: string | null;
  /** Profile's Actions: Mesita Prepayments Enabled (MESITA-3098). */
  prepay_enabled?: boolean;
  /** Basics' Reset (MESITA-2829): hand these fields back to Enrich. */
  reset_fields?: unknown;
};

export type PlaceUpdate = {
  /** The profiles patch. */
  update: Record<string, unknown>;
  /** Families to write on place_profiles; undefined = not sent, null = clear. */
  familyKeys: string[] | null | undefined;
  /** Operator fields handed back to Enrich (Basics' Reset). */
  resetFields: OperatorField[];
};

const fail = (response: Response) => ({ ok: false as const, response });

export function buildPlaceUpdate(
  body: UpdateBody,
  families: readonly PlaceFamily[],
  limits: PlaceEditLimits = {},
): ({ ok: true } & PlaceUpdate) | { ok: false; response: Response } {
  const update: Record<string, unknown> = {};
  const capped = (sent: number | undefined, code: number) => Math.min(sent ?? code, code);
  const MAX_DESCRIPTION_LEN = capped(limits.descriptionMax, ENRICH_FIELD_LIMITS.description.max);
  const MAX_TAGS = capped(limits.tagsMax, ENRICH_FIELD_LIMITS.tagsPerPlace.max);
  if ("hours" in body) {
    const cleaned = sanitiseHours(body.hours);
    if (cleaned === "invalid") {
      return fail(json(
        {
          ok: false,
          error:
            "hours must be a map of weekday → [{open,close}] with HH:MM values",
        },
        400,
      ));
    }
    update.hours = cleaned;
  }
  if ("phone" in body) {
    // Phones ALWAYS carry a country code (E.164). Null/empty clears; anything
    // else must read as a phone (reservationPhone) and is stored normalized.
    const raw = reservationPhone(body.phone);
    const bare = typeof body.phone === "string" && body.phone.trim() !== "" && !body.phone.trim().startsWith("+");
    if (raw === undefined || bare) {
      return fail(json(
        {
          ok: false,
          code: "phone_needs_country_code",
          error: "phone must include a country code, e.g. +52 81 8378 2164.",
        },
        400,
      ));
    }
    update.phone = raw;
  }
  const mediaError = applyMediaUpdates(body, update, limits.galleryMax);
  if (mediaError) return { ok: false, response: mediaError };
  
  // External + social URLs — each optional, each validated to https://.
  for (const field of URL_FIELDS) {
    if (!(field in body)) continue;
    const raw = body[field as UrlField];
    if (raw == null || (typeof raw === "string" && raw.trim() === "")) {
      update[field] = null;
      continue;
    }
    if (!isChannelUrl(field, raw)) {
      return fail(json(
        { ok: false, error: `${field} must be a valid https:// URL${field === "website_url" ? "" : " on its own site"}` },
        400,
      ));
    }
    update[field] = raw.trim();
  }
  
  // Place-redesign editable fields.
  if ("description" in body) {
    if (typeof body.description === "string" && body.description.trim().length > MAX_DESCRIPTION_LEN) {
      return fail(json({ ok: false, code: "description_too_long", error: "description too long", max: MAX_DESCRIPTION_LEN }, 400));
    }
    update.description = optString(body.description, MAX_DESCRIPTION_LEN);
  }
  if ("tags" in body) {
    const raw = body.tags;
    if (raw !== null && raw !== undefined && !Array.isArray(raw)) {
      return fail(json({ ok: false, error: "tags must be a list of slugs" }, 400));
    }
    const tags = [...new Set(
      (raw ?? []).filter((t): t is string => typeof t === "string").map((t) => t.trim()).filter(Boolean),
    )];
    if (tags.length > MAX_TAGS) {
      return fail(json({ ok: false, code: "too_many_tags", error: `at most ${MAX_TAGS} tags`, max: MAX_TAGS }, 400));
    }
    // An unknown slug is refused by the taxonomy trigger.
    update.tags = tags;
  }
  // Mesita Families (MESITA-2893): the operator's few of the twenty-five. Validated
  // against the live vocabulary here, so the 400 names the slug instead of the
  // trigger's bare "unknown family"; the handler writes them on place_profiles,
  // because the profiles view's INSTEAD OF trigger drops family_keys.
  let familyKeys: string[] | null | undefined;
  if ("family_keys" in body) {
    if (families.length === 0) {
      return fail(json({ ok: false, error: "Family vocabulary unavailable" }, 500));
    }
    const read = readFamilyKeysBody(body.family_keys, families, limits.familiesMax);
    if (!read.ok) return fail(json(read.body, read.status));
    familyKeys = read.keys;
  }
  // Business › Reservations' switch (MESITA-2787; the switch alone since
  // MESITA-3622). Reservations are received by phone, so the channel no
  // longer rides the flip and no trigger rewrites the switch from it; an
  // older build's reservation_channel is ignored.
  if ("reservations_enabled" in body) {
    if (typeof body.reservations_enabled !== "boolean") {
      return fail(json({ ok: false, error: "reservations_enabled must be a boolean" }, 400));
    }
    update.reservations_enabled = body.reservations_enabled;
  }
  // Business › Reservations' Reservations phone (MESITA-3601, Pato: "You can
  // add another phone number for Reservations, not necessarily the one in
  // Google"). The Reservationist dials reservation_target, else
  // place_profiles.phone (Google's), so null hands it back to
  // Google's number. Enrich never writes it. Ten bare digits are Mexican.
  if ("reservation_target" in body) {
    const target = reservationPhone(body.reservation_target);
    if (target === undefined) {
      return fail(json(
        {
          ok: false,
          code: "reservation_phone_invalid",
          error: "Type the full phone number with its country code, e.g. +52 81 8378 2164.",
        },
        400,
      ));
    }
    update.reservation_target = target;
  }
  // Profile's Actions: Mesita Prepayments Enabled (MESITA-3098). On, the
  // place screen's Mesita Prepay sells a Wallet balance here. Nothing else
  // writes it, so it needs no channel.
  if ("prepay_enabled" in body) {
    if (typeof body.prepay_enabled !== "boolean") {
      return fail(json({ ok: false, error: "prepay_enabled must be true or false" }, 400));
    }
    update.prepay_enabled = body.prepay_enabled;
  }
  // Basics' Reset (MESITA-2829): a list of operator-owned fields to hand
  // back to Enrich. It may ride alone, with no edit.
  const resetFields: OperatorField[] = [];
  if ("reset_fields" in body) {
    // "name" was a field before MESITA-6669; an older build's Reset of it is a no-op.
    const fields = Array.isArray(body.reset_fields) ? body.reset_fields.filter((f) => f !== "name") : null;
    if (!fields || !fields.every(isOperatorField)) {
      return fail(json({ ok: false, error: "reset_fields must list description, tags, family_keys or photos" }, 400));
    }
    resetFields.push(...fields);
  }
  if (Object.keys(update).length === 0 && resetFields.length === 0 && familyKeys === undefined) {
    return fail(json({ ok: false, error: "No editable fields provided" }, 400));
  }
  return { ok: true, update, familyKeys, resetFields };
}

/** A Reservations phone as E.164: `+` and 10–15 digits; ten bare digits get
 *  +52. Null or blank clears (null); anything else unreadable is undefined. */
export function reservationPhone(raw: unknown): string | null | undefined {
  if (raw === null) return null;
  if (typeof raw !== "string") return undefined;
  const t = raw.trim();
  if (!t) return null;
  if (!/^\+?[0-9 ()\-.]+$/.test(t)) return undefined;
  const digits = phoneDigits(t);
  if (!t.startsWith("+")) return digits.length === 10 ? `+52${digits}` : undefined;
  return digits.length >= 10 && digits.length <= 15 && digits[0] !== "0" ? `+${digits}` : undefined;
}
