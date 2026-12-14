// The Edition page's shapes (MESITA-6908). The keys, defaults and ranges are
// the server's (_shared/edition/edition-config.ts): the page prints what the
// read answers and holds no copy of the ranges or the category list.

/** The number settings, in the page's order. MESITA-6925 added the last
 *  five: they were code constants on the profile edit paths. */
export const NUMBER_KEYS = [
  "max_photo_mb",
  "max_gallery_photos",
  "max_description_chars",
  "max_tags",
  "max_families",
  "max_guest_name_chars",
  "instagram_photo_gap_minutes",
] as const;
export type NumberKey = (typeof NUMBER_KEYS)[number];

export type EditionConfig = {
  check_photos: boolean;
  check_text: boolean;
  refused_categories: string[];
} & Record<NumberKey, number>;

export type Range = { min: number; max: number };
export type EditionLimits = Record<NumberKey, Range>;
/** One moderation category, and whether OpenAI judges it on a photo. */
export type EditionCategory = { key: string; photos: boolean };

/** What the page shows while the settings have not loaded: the server's
 *  launch values. Save stays off until a real read lands. */
export const DEFAULT_CONFIG: EditionConfig = {
  check_photos: true,
  check_text: true,
  refused_categories: ["sexual", "sexual/minors", "violence/graphic", "self-harm"],
  max_photo_mb: 8,
  max_gallery_photos: 10,
  max_description_chars: 2000,
  max_tags: 20,
  max_families: 7,
  max_guest_name_chars: 60,
  instagram_photo_gap_minutes: 60,
};
export const DEFAULT_LIMITS: EditionLimits = {
  max_photo_mb: { min: 1, max: 8 },
  max_gallery_photos: { min: 1, max: 10 },
  max_description_chars: { min: 100, max: 2000 },
  max_tags: { min: 1, max: 20 },
  max_families: { min: 1, max: 7 },
  max_guest_name_chars: { min: 10, max: 60 },
  instagram_photo_gap_minutes: { min: 10, max: 1440 },
};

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
    ...(Object.fromEntries(NUMBER_KEYS.map((k) => [k, int(o[k], DEFAULT_CONFIG[k])])) as Record<NumberKey, number>),
  };
}

export function coerceLimits(raw: unknown): EditionLimits {
  const o = isRecord(raw) ? raw : {};
  const range = (v: unknown, fallback: Range): Range =>
    isRecord(v) && typeof v.min === "number" && typeof v.max === "number" ? { min: v.min, max: v.max } : fallback;
  return Object.fromEntries(NUMBER_KEYS.map((k) => [k, range(o[k], DEFAULT_LIMITS[k])])) as EditionLimits;
}

export function coerceCategories(raw: unknown): EditionCategory[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isRecord)
    .filter((c) => typeof c.key === "string")
    .map((c) => ({ key: c.key as string, photos: c.photos === true }));
}

/** The keys this save changes: a save sends only these. */
export function changedKeys(cfg: EditionConfig, saved: EditionConfig): Partial<EditionConfig> {
  const out: Partial<EditionConfig> = {};
  if (cfg.check_photos !== saved.check_photos) out.check_photos = cfg.check_photos;
  if (cfg.check_text !== saved.check_text) out.check_text = cfg.check_text;
  if ([...cfg.refused_categories].sort().join() !== [...saved.refused_categories].sort().join()) {
    out.refused_categories = cfg.refused_categories;
  }
  for (const k of NUMBER_KEYS) if (cfg[k] !== saved[k]) out[k] = cfg[k];
  return out;
}

/** OpenAI's category names in plain words. An unknown key shows as it is. */
const CATEGORY_LABELS: Record<string, string> = {
  sexual: "Sexual content",
  "sexual/minors": "Sexual content involving minors",
  violence: "Violence",
  "violence/graphic": "Graphic violence",
  "self-harm": "Self-harm",
  "self-harm/intent": "Self-harm · intent",
  "self-harm/instructions": "Self-harm · instructions",
  harassment: "Harassment",
  "harassment/threatening": "Harassment with threats",
  hate: "Hate",
  "hate/threatening": "Hate with threats",
  illicit: "Illicit acts",
  "illicit/violent": "Illicit acts with violence",
};

export function categoryLabel(key: string): string {
  return CATEGORY_LABELS[key] ?? key;
}
