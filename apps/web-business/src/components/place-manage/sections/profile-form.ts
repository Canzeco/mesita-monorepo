// The Profile form's model (MESITA-7019 split it out of PlaceSection.tsx):
// the days, the link fields, the form a place loads into and the patch each
// box sends to business-place-update.

import { Globe, MapPin, type LucideIcon } from "lucide-react";
import type { AdminPlace, PlaceFieldLimits } from "../actions";
import { word } from "@/i18n/word";

export const DAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;
export type Day = (typeof DAYS)[number];

/** The host is the domain or one of its subdomains: never a look-alike such
 *  as ubereats.com.evil.example or myopentable.example (MESITA-6030). */
export function hostIs(host: string, domains: readonly string[]): boolean {
  const h = host.toLowerCase();
  return domains.some((d) => h === d || h.endsWith(`.${d}`));
}

/** A day's name in the console's language, capitalised ("Monday", "Lunes",
 *  "Segunda-feira"): 2024-01-01 was a Monday. */
export function weekdayName(day: Day, language: string): string {
  const name = new Date(Date.UTC(2024, 0, 1 + DAYS.indexOf(day))).toLocaleDateString(language, { weekday: "long", timeZone: "UTC" });
  return name.charAt(0).toLocaleUpperCase(language) + name.slice(1);
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** The Basics fields an operator may own (MESITA-2829, families MESITA-2893). */
export type OperatorField = "description" | "tags" | "family_keys";

// Brand marks live in /public/channels (Simple Icons SVGs, same set as
// consumer). Generic contact fields keep lucide fallbacks.
/** A link field on the place row. */
type ChannelKey = "website_url" | "instagram_url" | "facebook_url" | "whatsapp_url" | "google_maps_url" | "uber_eats_url" | "opentable_url" | "foursquare_url";

export const CHANNELS: {
  key: ChannelKey;
  label: string;
  logo?: string;
  Icon?: LucideIcon;
  /** Native-locked — shown read-only, never patched (MESITA-468). */
  readOnly?: boolean;
}[] = [
  { key: "website_url", get label() { return word("profile.label.website"); }, Icon: Globe },
  { key: "instagram_url", label: "Instagram", logo: "/channels/instagram.svg" },
  { key: "facebook_url", label: "Facebook", logo: "/channels/facebook.svg" },
  { key: "whatsapp_url", label: "WhatsApp", logo: "/channels/whatsapp.svg" },
  {
    key: "google_maps_url",
    label: "Google Maps",
    logo: "/channels/googlemaps.svg",
    readOnly: true,
  },
  {
    key: "uber_eats_url",
    label: "Uber Eats",
    logo: "/channels/ubereats-mark.svg",
  },
  { key: "opentable_url", label: "OpenTable", logo: "/channels/opentable.svg" },
  // Found by the Foursquare match, never typed (MESITA-4552); its score
  // sits where Instagram and Facebook show followers.
  { key: "foursquare_url", label: "Foursquare", Icon: MapPin, readOnly: true },
];

const EDITABLE_CHANNELS = CHANNELS.filter((c) => !c.readOnly);

/** `more`: the day's later ranges (14:00–17:00, then 19:00–23:00). */
export type DayHours = { closed: boolean; open: string; close: string; more: { open: string; close: string }[] };
// Address is deliberately absent: it is native (Google/Enricher-sourced) and
// business-place-update does not accept it — Location renders read-only.
export type Form = {
  /** Canonical Presentation — English (Mesita core). The column stays
   * `description`; the FIELD is Presentation (Pato, 2026-08-23). */
  description: string;
  /** Mesita tags, place_tags slugs (editable, MESITA-2836). */
  tags: string[];
  /** Mesita families, place_families slugs (editable, MESITA-2893). */
  family_keys: string[];
  phone: string;
  channels: Record<string, string>;
  hours: Record<Day, DayHours>;
};

// The form holds what is stored, whole: a stored text longer than today's
// limit loads untruncated, and the limits bind only what the operator types
// (the inputs' onChange) and what a save sends (MESITA-6030).
export function placeToForm(v: AdminPlace): Form {
  const hours = {} as Record<Day, DayHours>;
  for (const d of DAYS) {
    const ranges = v.hours?.[d];
    const first = Array.isArray(ranges) ? ranges[0] : undefined;
    hours[d] = first
      ? {
          closed: false,
          open: first.open ?? "",
          close: first.close ?? "",
          more: ranges!.slice(1).map((r) => ({ open: r.open ?? "", close: r.close ?? "" })),
        }
      : { closed: true, open: "", close: "", more: [] };
  }
  const channels: Record<string, string> = {};
  for (const c of CHANNELS) channels[c.key] = str(v[c.key]);
  return {
    description: v.description ?? "",
    tags: (Array.isArray(v.tags) ? v.tags : []).filter((t): t is string => typeof t === "string"),
    // Undefined is the view's word for "none stored", never a pick.
    family_keys: (Array.isArray(v.family_keys) ? v.family_keys : []).filter(
      (f): f is string => typeof f === "string" && f !== "undefined",
    ),
    phone: v.phone ?? "",
    channels,
    hours,
  };
}

// Build a partial business-place-update patch for one Place box.
// Empty strings become null so a cleared field actually clears.
type PlaceBox = "basics" | "time" | "channels";

export function boxToPatch(
  box: PlaceBox,
  f: Form,
  id: string,
  limits: PlaceFieldLimits,
  saved?: Form,
): Record<string, unknown> & { id: string } {
  const nz = (s: string) => (s.trim() ? s.trim() : null);
  if (box === "basics") {
    // Each Basics key rides only when it differs from what is saved
    // (MESITA-2893 for families, MESITA-6030 for the rest): the door marks a
    // sent key as operator-owned, and an untouched one must stay Enrich's.
    const changed = (k: "description" | "tags" | "family_keys") =>
      !saved || !sliceEqual(f[k], saved[k]);
    return {
      id,
      ...(changed("description") ? { description: nz(f.description.slice(0, limits.descriptionMax)) } : {}),
      ...(changed("tags") ? { tags: f.tags.slice(0, limits.tagsPerPlaceMax) } : {}),
      ...(changed("family_keys") ? { family_keys: f.family_keys.slice(0, limits.familiesPerPlaceMax) } : {}),
    };
  }
  if (box === "time") {
    const hours: Record<string, { open: string; close: string }[]> = {};
    for (const d of DAYS) {
      const h = f.hours[d];
      if (!h.closed && h.open && h.close)
        hours[d] = [{ open: h.open, close: h.close }, ...h.more];
    }
    return { id, hours };
  }
  if (box === "channels") {
    const patch: Record<string, unknown> & { id: string } = {
      id,
      phone: nz(f.phone),
    };
    for (const c of EDITABLE_CHANNELS)
      patch[c.key] = nz(f.channels[c.key]);
    return patch;
  }
  throw new Error(`unknown Place box: ${String(box)}`);
}

export function sliceEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
