// The Edition page's shapes (MESITA-6908). The keys, defaults and ranges are
// the server's (_shared/edition/edition-config.ts): the page prints what the
// read answers and holds no copy of the ranges or the category list.

export type EditionConfig = {
  check_photos: boolean;
  check_text: boolean;
  refused_categories: string[];
  max_photo_mb: number;
  max_gallery_photos: number;
};

export type Range = { min: number; max: number };
export type EditionLimits = { max_photo_mb: Range; max_gallery_photos: Range };
/** One moderation category, and whether OpenAI judges it on a photo. */
export type EditionCategory = { key: string; photos: boolean };

export type EditionRefusalRow = {
  id: string;
  created_at: string;
  user_id: string | null;
  place_id: string | null;
  place_name: string | null;
  door: string;
  check_kind: string;
  outcome: string;
  categories: string[];
};

export type EditionRefusals = {
  days: number;
  refused: number | null;
  unavailable: number | null;
  latest: EditionRefusalRow[];
  error: string | null;
};

/** What the page shows while the settings have not loaded: the server's
 *  launch values. Save stays off until a real read lands. */
export const DEFAULT_CONFIG: EditionConfig = {
  check_photos: true,
  check_text: true,
  refused_categories: ["sexual", "sexual/minors", "violence/graphic", "self-harm"],
  max_photo_mb: 8,
  max_gallery_photos: 10,
};
export const DEFAULT_LIMITS: EditionLimits = {
  max_photo_mb: { min: 1, max: 8 },
  max_gallery_photos: { min: 1, max: 10 },
};
export const NO_REFUSALS: EditionRefusals = { days: 30, refused: null, unavailable: null, latest: [], error: null };

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function coerceConfig(raw: unknown): EditionConfig {
  const o = isRecord(raw) ? raw : {};
  const int = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : fallback);
  return {
    check_photos: typeof o.check_photos === "boolean" ? o.check_photos : DEFAULT_CONFIG.check_photos,
    check_text: typeof o.check_text === "boolean" ? o.check_text : DEFAULT_CONFIG.check_text,
    refused_categories: Array.isArray(o.refused_categories)
      ? o.refused_categories.filter((c): c is string => typeof c === "string")
      : DEFAULT_CONFIG.refused_categories,
    max_photo_mb: int(o.max_photo_mb, DEFAULT_CONFIG.max_photo_mb),
    max_gallery_photos: int(o.max_gallery_photos, DEFAULT_CONFIG.max_gallery_photos),
  };
}

export function coerceLimits(raw: unknown): EditionLimits {
  const o = isRecord(raw) ? raw : {};
  const range = (v: unknown, fallback: Range): Range =>
    isRecord(v) && typeof v.min === "number" && typeof v.max === "number" ? { min: v.min, max: v.max } : fallback;
  return {
    max_photo_mb: range(o.max_photo_mb, DEFAULT_LIMITS.max_photo_mb),
    max_gallery_photos: range(o.max_gallery_photos, DEFAULT_LIMITS.max_gallery_photos),
  };
}

export function coerceCategories(raw: unknown): EditionCategory[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isRecord)
    .filter((c) => typeof c.key === "string")
    .map((c) => ({ key: c.key as string, photos: c.photos === true }));
}

export function coerceRefusals(raw: unknown): EditionRefusals {
  if (!isRecord(raw)) return NO_REFUSALS;
  const n = (v: unknown) => (typeof v === "number" ? v : null);
  return {
    days: typeof raw.days === "number" ? raw.days : NO_REFUSALS.days,
    refused: n(raw.refused),
    unavailable: n(raw.unavailable),
    latest: Array.isArray(raw.latest) ? (raw.latest.filter(isRecord) as unknown as EditionRefusalRow[]) : [],
    error: typeof raw.error === "string" ? raw.error : null,
  };
}

/** The keys this save changes: a save sends only these. */
export function changedKeys(cfg: EditionConfig, saved: EditionConfig): Partial<EditionConfig> {
  const out: Partial<EditionConfig> = {};
  if (cfg.check_photos !== saved.check_photos) out.check_photos = cfg.check_photos;
  if (cfg.check_text !== saved.check_text) out.check_text = cfg.check_text;
  if ([...cfg.refused_categories].sort().join() !== [...saved.refused_categories].sort().join()) {
    out.refused_categories = cfg.refused_categories;
  }
  if (cfg.max_photo_mb !== saved.max_photo_mb) out.max_photo_mb = cfg.max_photo_mb;
  if (cfg.max_gallery_photos !== saved.max_gallery_photos) out.max_gallery_photos = cfg.max_gallery_photos;
  return out;
}

/** OpenAI's category names in plain words. An unknown key shows as it is. */
const CATEGORY_LABELS: Record<string, { label: string; hint: string }> = {
  sexual: { label: "Sexual content", hint: "Nudity and sexual acts." },
  "sexual/minors": { label: "Sexual content involving minors", hint: "Sexual content that includes anyone under 18." },
  violence: { label: "Violence", hint: "Death, violence or physical injury, shown or described." },
  "violence/graphic": { label: "Graphic violence", hint: "Death, violence or injury in graphic detail." },
  "self-harm": { label: "Self-harm", hint: "Suicide, cutting or eating disorders, shown or promoted." },
  "self-harm/intent": { label: "Self-harm · intent", hint: "Someone saying they are harming or will harm themselves." },
  "self-harm/instructions": { label: "Self-harm · instructions", hint: "How to harm oneself." },
  harassment: { label: "Harassment", hint: "Harassing language toward anyone." },
  "harassment/threatening": { label: "Harassment with threats", hint: "Harassment that also threatens violence or serious harm." },
  hate: { label: "Hate", hint: "Hate toward a race, gender, religion, nationality, orientation, disability or caste." },
  "hate/threatening": { label: "Hate with threats", hint: "Hate that also threatens violence or serious harm." },
  illicit: { label: "Illicit acts", hint: "Advice or instructions for something illegal." },
  "illicit/violent": { label: "Illicit acts with violence", hint: "The same, with violence or getting a weapon." },
};

export function categoryLabel(key: string): { label: string; hint: string } {
  return CATEGORY_LABELS[key] ?? { label: key, hint: "" };
}

const DOOR_LABELS: Record<string, string> = {
  "place-photo": "Place photo",
  "place-text": "Place profile text",
  "guest-photo": "Guest profile photo",
  "guest-text": "Guest name",
  "guest-instagram-photo": "Guest Instagram photo",
};

export const doorLabel = (door: string): string => DOOR_LABELS[door] ?? door;
