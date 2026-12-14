// The Edition settings (MESITA-6908): the rules for what a person changes by
// hand. Stored in app_config.edition_config, edited on Admin › Configurations
// › Edition, read here and nowhere else.
//
//   check_photos        send every hand-uploaded photo to OpenAI's moderation
//   check_text          the same on hand-typed profile text
//   refused_categories  the moderation categories that refuse an edit
//   max_photo_mb        the largest photo a place may upload
//   max_gallery_photos  the most photos a place's gallery holds on a hand save
//
// A missing or bad key reads its default, so an empty blob means both checks
// on. A settings read that fails reads the defaults too: the checks stay on.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { asRecord, bool, num } from "../core/config-coerce.ts";
import { MODERATION_CATEGORIES, type ModerationCategory } from "../integrations/openai/moderation.ts";
import { ENRICH_FIELD_LIMITS } from "../enrich/enrich-field-limits.ts";

export type EditionConfig = {
  check_photos: boolean;
  check_text: boolean;
  refused_categories: ModerationCategory[];
  max_photo_mb: number;
  max_gallery_photos: number;
};

/** The place-images bucket takes 8 MB at most, so the setting can only go lower. */
export const PHOTO_MB = { min: 1, max: 8 } as const;
/** A gallery never holds more than Enrich's own cap. */
export const GALLERY_PHOTOS = { min: 1, max: ENRICH_FIELD_LIMITS.photos.max } as const;

/** The ranges a save is refused by, sent with every answer of the section. */
export const EDITION_LIMITS = {
  max_photo_mb: PHOTO_MB,
  max_gallery_photos: GALLERY_PHOTOS,
} as const;

/** Refused from day one: sexual content, sexual content involving minors,
 *  graphic violence and self-harm. */
export const DEFAULT_REFUSED: readonly ModerationCategory[] = [
  "sexual",
  "sexual/minors",
  "violence/graphic",
  "self-harm",
];

export const DEFAULT_EDITION_CONFIG: EditionConfig = {
  check_photos: true,
  check_text: true,
  refused_categories: [...DEFAULT_REFUSED],
  max_photo_mb: PHOTO_MB.max,
  max_gallery_photos: GALLERY_PHOTOS.max,
};

const isCategory = (v: unknown): v is ModerationCategory =>
  (MODERATION_CATEGORIES as readonly unknown[]).includes(v);

/** The stored blob as the server obeys it and the console renders it. Pure. */
export function editionConfigFrom(raw: unknown): EditionConfig {
  const o = asRecord(raw);
  const list = o.refused_categories;
  return {
    check_photos: bool(o.check_photos, DEFAULT_EDITION_CONFIG.check_photos),
    check_text: bool(o.check_text, DEFAULT_EDITION_CONFIG.check_text),
    // In OpenAI's order, no repeats. [] is a real value: nothing is refused.
    refused_categories: Array.isArray(list)
      ? MODERATION_CATEGORIES.filter((c) => list.includes(c))
      : [...DEFAULT_REFUSED],
    max_photo_mb: Math.round(num(o.max_photo_mb, DEFAULT_EDITION_CONFIG.max_photo_mb, PHOTO_MB.min, PHOTO_MB.max)),
    max_gallery_photos: Math.round(
      num(o.max_gallery_photos, DEFAULT_EDITION_CONFIG.max_gallery_photos, GALLERY_PHOTOS.min, GALLERY_PHOTOS.max),
    ),
  };
}

export type EditionChanges =
  | { ok: true; changes: Partial<EditionConfig> }
  | { ok: false; error: string };

function isIntIn(v: unknown, range: { min: number; max: number }): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= range.min && v <= range.max;
}

/** The keys a save sent, checked. Pure. Refuses, never coerces. */
export function validateEditionChanges(sent: unknown): EditionChanges {
  if (!sent || typeof sent !== "object" || Array.isArray(sent)) {
    return { ok: false, error: "config must be an object of edition keys" };
  }
  const o = sent as Record<string, unknown>;
  const has = (k: string) => Object.hasOwn(o, k);
  const changes: Partial<EditionConfig> = {};
  for (const key of ["check_photos", "check_text"] as const) {
    if (!has(key)) continue;
    if (typeof o[key] !== "boolean") return { ok: false, error: `${key} must be true or false` };
    changes[key] = o[key] as boolean;
  }
  if (has("refused_categories")) {
    const list = o.refused_categories;
    if (!Array.isArray(list) || !list.every(isCategory)) {
      return { ok: false, error: `refused_categories must be a list of ${MODERATION_CATEGORIES.join(", ")}` };
    }
    changes.refused_categories = MODERATION_CATEGORIES.filter((c) => list.includes(c));
  }
  if (has("max_photo_mb")) {
    if (!isIntIn(o.max_photo_mb, PHOTO_MB)) {
      return { ok: false, error: `max_photo_mb must be an integer ${PHOTO_MB.min}-${PHOTO_MB.max}` };
    }
    changes.max_photo_mb = o.max_photo_mb;
  }
  if (has("max_gallery_photos")) {
    if (!isIntIn(o.max_gallery_photos, GALLERY_PHOTOS)) {
      return { ok: false, error: `max_gallery_photos must be an integer ${GALLERY_PHOTOS.min}-${GALLERY_PHOTOS.max}` };
    }
    changes.max_gallery_photos = o.max_gallery_photos;
  }
  return { ok: true, changes };
}

/** The settings a hand edit obeys right now. Never throws: a failed read is
 *  the defaults, so the checks stay on. */
export async function loadEditionConfig(admin: SupabaseClient): Promise<EditionConfig> {
  try {
    const { data, error } = await admin.from("app_config").select("edition_config").eq("id", 1).maybeSingle();
    if (error) {
      console.error(`[edition] settings read failed, defaults used: ${error.message}`);
      return editionConfigFrom(null);
    }
    return editionConfigFrom((data as { edition_config?: unknown } | null)?.edition_config);
  } catch (e) {
    console.error(`[edition] settings read threw, defaults used: ${e instanceof Error ? e.message : String(e)}`);
    return editionConfigFrom(null);
  }
}
