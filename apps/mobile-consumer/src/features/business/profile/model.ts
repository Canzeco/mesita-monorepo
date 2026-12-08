// The profile editor's rules (web-business PlaceSection.tsx, a cited port):
// the form a place row becomes, and the one patch the save bar sends. Only
// keys that differ from the saved value travel, so an untouched field stays
// Enrich's.

import type { FieldLimits, ProfilePlace } from "./api";

export const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type Day = (typeof DAYS)[number];

/** A day's name in the reader's language, capitalised: 2024-01-01 was a Monday. */
export function weekdayName(day: Day, lng: string): string {
  let name: string;
  try {
    name = new Date(Date.UTC(2024, 0, 1 + DAYS.indexOf(day))).toLocaleDateString(lng, { weekday: "long", timeZone: "UTC" });
  } catch {
    name = day;
  }
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The fields an operator may own; Reset hands one back to Enrich. */
export type OperatorField = "name" | "description" | "tags" | "family_keys" | "photos";

export type ChannelKey =
  | "website_url"
  | "instagram_url"
  | "facebook_url"
  | "whatsapp_url"
  | "google_maps_url"
  | "uber_eats_url"
  | "opentable_url"
  | "foursquare_url";

export const CHANNELS: { key: ChannelKey; label: string; readOnly?: boolean }[] = [
  { key: "website_url", label: "Website" },
  { key: "instagram_url", label: "Instagram" },
  { key: "facebook_url", label: "Facebook" },
  { key: "whatsapp_url", label: "WhatsApp" },
  { key: "google_maps_url", label: "Google Maps", readOnly: true },
  { key: "uber_eats_url", label: "Uber Eats" },
  { key: "opentable_url", label: "OpenTable" },
  { key: "foursquare_url", label: "Foursquare", readOnly: true },
];
const EDITABLE = CHANNELS.filter((c) => !c.readOnly);

const OPENTABLE_DOMAINS = [
  "opentable.com",
  "opentable.com.mx",
  "opentable.ca",
  "opentable.co.uk",
  "opentable.ie",
  "opentable.de",
  "opentable.es",
  "opentable.it",
  "opentable.nl",
  "opentable.jp",
  "opentable.com.au",
  "opentable.ae",
  "opentable.sg",
  "opentable.hk",
  "opentable.co.th",
  "opentable.com.tw",
];

/** The domain or one of its subdomains, never a look-alike. */
function hostIs(host: string, domains: readonly string[]): boolean {
  const h = host.toLowerCase();
  return domains.some((d) => h === d || h.endsWith(`.${d}`));
}

/** "Uber Eats" / "OpenTable" when the link is that service's own store page. */
export function verifiedAction(key: ChannelKey, value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (key === "uber_eats_url" && hostIs(url.hostname, ["ubereats.com"]) && url.pathname.includes("/store/")) return "Uber Eats";
    if (key === "opentable_url" && hostIs(url.hostname, OPENTABLE_DOMAINS) && url.pathname.startsWith("/r/")) return "OpenTable";
  } catch {
    return null;
  }
  return null;
}

export type Range = { open: string; close: string };
export type DayHours = { closed: boolean; open: string; close: string; more: Range[] };
export type Form = {
  name: string;
  description: string;
  tags: string[];
  family_keys: string[];
  phone: string;
  channels: Record<ChannelKey, string>;
  hours: Record<Day, DayHours>;
  /** The gallery, cover first (web PhotosCard). */
  photos: string[];
  /** The profile picture the place picked; null follows the cover (web ProfilePictureCard). */
  picture: string | null;
};

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "undefined") : []);

export function placeToForm(v: ProfilePlace): Form {
  const hours = {} as Record<Day, DayHours>;
  for (const d of DAYS) {
    const ranges = v.hours?.[d];
    const first = Array.isArray(ranges) ? ranges[0] : undefined;
    hours[d] = first
      ? { closed: false, open: first.open ?? "", close: first.close ?? "", more: (ranges ?? []).slice(1).map((r) => ({ open: r.open ?? "", close: r.close ?? "" })) }
      : { closed: true, open: "", close: "", more: [] };
  }
  const channels = {} as Record<ChannelKey, string>;
  for (const c of CHANNELS) channels[c.key] = v[c.key] ?? "";
  return {
    name: v.name ?? "",
    description: v.description ?? "",
    tags: strings(v.tags),
    family_keys: strings(v.family_keys),
    phone: v.phone ?? "",
    channels,
    hours,
    photos: strings(v.photos).filter((u) => u.trim() !== ""),
    picture: typeof v.profile_photo_pick === "string" && v.profile_photo_pick ? v.profile_photo_pick : null,
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Which of the page's boxes hold unsaved edits. */
export function dirtyBoxes(form: Form, saved: Form): { basics: boolean; time: boolean; channels: boolean; photos: boolean; picture: boolean } {
  return {
    basics: !same([form.name, form.description, form.tags, form.family_keys], [saved.name, saved.description, saved.tags, saved.family_keys]),
    time: !same(form.hours, saved.hours),
    channels: !same([form.channels, form.phone], [saved.channels, saved.phone]),
    photos: !same(form.photos, saved.photos),
    picture: form.picture !== saved.picture,
  };
}

/** The save bar's names, in the web's order (dirtySections.ts). */
export function dirtyNames(form: Form, saved: Form): string[] {
  const d = dirtyBoxes(form, saved);
  return [d.basics || d.time || d.channels ? "Place" : null, d.photos ? "Photos" : null, d.picture ? "Profile picture" : null].filter((x): x is string => x !== null);
}

export type PatchResult = { kind: "clean" } | { kind: "invalid"; day: Day } | { kind: "patch"; patch: Record<string, unknown> & { id: string } };

/** The one patch (web PlaceSection boxToPatch, joined): Basics sends only
 *  its changed keys, trimmed to the limits; Hours and Links send their box
 *  whole once touched; Photos sends the gallery and Profile picture the
 *  pick (null follows the cover); a day with half a shift blocks the save. */
export function buildPatch(id: string, form: Form, saved: Form, limits: FieldLimits): PatchResult {
  const dirty = dirtyBoxes(form, saved);
  if (!Object.values(dirty).some(Boolean)) return { kind: "clean" };
  const nz = (s: string) => (s.trim() ? s.trim() : null);
  const patch: Record<string, unknown> & { id: string } = { id };
  if (dirty.time) {
    const half = DAYS.find((d) => !form.hours[d].closed && [form.hours[d], ...form.hours[d].more].some((r) => !r.open || !r.close));
    if (half) return { kind: "invalid", day: half };
    const hours: Record<string, Range[]> = {};
    for (const d of DAYS) {
      const h = form.hours[d];
      if (!h.closed && h.open && h.close) hours[d] = [{ open: h.open, close: h.close }, ...h.more];
    }
    patch.hours = hours;
  }
  if (dirty.basics) {
    if (!same(form.name, saved.name)) {
      const name = form.name.trim().slice(0, limits.placeNameMax);
      patch.name = name.length > 0 ? name : null;
    }
    if (!same(form.description, saved.description)) patch.description = nz(form.description.slice(0, limits.descriptionMax));
    if (!same(form.tags, saved.tags)) patch.tags = form.tags.slice(0, limits.tagsPerPlaceMax);
    if (!same(form.family_keys, saved.family_keys)) patch.family_keys = form.family_keys.slice(0, limits.familiesPerPlaceMax);
  }
  if (dirty.channels) {
    patch.phone = nz(form.phone);
    for (const c of EDITABLE) patch[c.key] = nz(form.channels[c.key]);
  }
  if (dirty.photos) patch.photos = form.photos.slice(0, limits.photosMax);
  if (dirty.picture) patch.profile_photo = form.picture;
  return { kind: "patch", patch };
}

/** Google's main type: the first that is not an address part, else the category. */
const GOOGLE_TABLE_B = new Set([
  "administrative_area_level_3", "administrative_area_level_4", "administrative_area_level_5", "administrative_area_level_6",
  "administrative_area_level_7", "archipelago", "colloquial_area", "continent", "establishment", "finance", "food",
  "general_contractor", "geocode", "health", "intersection", "landmark", "natural_feature", "neighborhood",
  "place_of_worship", "plus_code", "point_of_interest", "political", "postal_code_prefix", "postal_code_suffix",
  "postal_town", "premise", "route", "street_address", "sublocality", "sublocality_level_1", "sublocality_level_2",
  "sublocality_level_3", "sublocality_level_4", "sublocality_level_5", "subpremise", "town_square",
]);
export function googleMainType(place: ProfilePlace): string | null {
  const slugs = (place.google_types ?? [])
    .map((v) => (typeof v === "string" ? v : v && typeof v === "object" && typeof (v as { key?: unknown }).key === "string" ? (v as { key: string }).key : ""))
    .map((s) => s.trim())
    .filter(Boolean);
  return slugs.filter((s) => !GOOGLE_TABLE_B.has(s))[0] ?? place.category ?? null;
}

/** A label with its leading emoji dropped. */
export function withoutEmoji(label: string): string {
  const start = label.search(/[\p{L}\p{N}]/u);
  return start > 0 ? label.slice(start).trim() : label.trim();
}

export function googleAddress(place: ProfilePlace): string {
  const g = place.google_address;
  const formatted = g && typeof g === "object" && !Array.isArray(g) ? (g as { formattedAddress?: unknown }).formattedAddress : null;
  return (typeof formatted === "string" && formatted.trim()) || place.address?.trim() || "—";
}

const PRICE_NAMES = ["", "Budget", "Casual", "Upscale", "Fine dining"] as const;
const LEVEL_RANGES: Record<1 | 2 | 3 | 4, [number, number]> = { 1: [100, 200], 2: [200, 300], 3: [300, 500], 4: [500, 800] };
export const MAX_PRICE_LEVEL = 4;

/** "$$" of four, "Casual", "MX$200–300 per person"; null without a level. */
export function priceParts(level: number | null | undefined, prefix: (code: string) => string, currency: string | null | undefined) {
  if (level == null || level < 1) return null;
  const n = Math.min(MAX_PRICE_LEVEL, Math.round(level)) as 1 | 2 | 3 | 4;
  const [min, max] = LEVEL_RANGES[n];
  const code = (currency || "MXN").toUpperCase();
  const p = prefix(code).trim();
  const range = p !== "" && p !== code ? `${p}${min}–${max} per person` : `${min}–${max} ${code} per person`;
  return { n, name: PRICE_NAMES[n], range };
}

export function statNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number.parseFloat(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/** "950", "1.2K", "3.4M" in English; another language its own compact form. */
export function compactCount(n: number, lng: string): string {
  if (lng === "en") {
    if (n < 1_000) return n.toLocaleString("en-US");
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    return `${(n / 1_000).toFixed(1)}K`;
  }
  if (n < 1_000) return n.toLocaleString(lng);
  try {
    return new Intl.NumberFormat(lng, { notation: "compact", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);
  } catch {
    return n.toLocaleString("en-US");
  }
}

/** "America/Monterrey (CST)": the zone the times are in; null without one. */
export function zoneLabel(timezone: string | null): string | null {
  if (!timezone) return null;
  try {
    const short = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? "";
    return `${timezone.replace(/_/g, " ")}${short ? ` (${short})` : ""}`;
  } catch {
    return null;
  }
}
