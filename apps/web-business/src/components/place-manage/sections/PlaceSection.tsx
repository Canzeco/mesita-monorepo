"use client";

import { type ReactNode, useMemo, useState } from "react";
import { ClockIcon, GlobeIcon, MapPinIcon, StorefrontIcon } from "@phosphor-icons/react/dist/ssr";
import { Globe, MapPin, Star, type LucideIcon } from "lucide-react";
import {
  type AdminPlace,
  type PlaceFieldLimits,
  updatePlace,
} from "../actions";
import { PlaceFamilyField } from "../PlaceFamilyField";
import {
  PlaceGoogleCategoriesField,
  PlaceMesitaTagsField,
} from "../PlaceCategoryListFields";
import { googleFormattedAddress } from "../google-location";
import {
  OpenLink,
  PhoneField,
  ReadField,
  SectionCard,
  TextArea,
  TextField,
} from "@/components/ui/manage";
import { usePlaceContext } from "../PlaceContext";
import { ReviewsSummary } from "./ReviewsSummary";
import { PhotosCard } from "./PhotosCard";
import { ProfilePictureCard } from "./ProfilePictureCard";
import { useSectionSaver } from "../useSectionDirty";
import {
  formatPlacePriceRange,
  MAX_PRICE_LEVEL,
  priceLevelName,
} from "../place-price";
import { attempt } from "@/lib/attempt";
import type { TFunction } from "i18next";
import { useLanguage, useT } from "@/i18n/useT";
import { dateLocale } from "@/i18n/date-locale";

const DAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;
type Day = (typeof DAYS)[number];

/** A day's name in the console's language, capitalised ("Monday", "Lunes",
 *  "Segunda-feira"): 2024-01-01 was a Monday. */
function weekdayName(day: Day, language: string): string {
  const name = new Date(Date.UTC(2024, 0, 1 + DAYS.indexOf(day))).toLocaleDateString(language, { weekday: "long", timeZone: "UTC" });
  return name.charAt(0).toLocaleUpperCase(language) + name.slice(1);
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** The Basics fields an operator may own (MESITA-2829, families MESITA-2893). */
type OperatorField = "name" | "description" | "tags" | "family_keys";

// Brand marks live in /public/channels (Simple Icons SVGs, same set as
// consumer). Generic contact fields keep lucide fallbacks.
const CHANNELS: {
  key: keyof AdminPlace;
  label: string;
  logo?: string;
  Icon?: LucideIcon;
  /** Native-locked — shown read-only, never patched (MESITA-468). */
  readOnly?: boolean;
}[] = [
  { key: "website_url", label: "Website", Icon: Globe },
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

/** OpenTable's own domains, one per country it serves. */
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

/** The host is the domain or one of its subdomains: never a look-alike such
 *  as ubereats.com.evil.example or myopentable.example (MESITA-6030). */
function hostIs(host: string, domains: readonly string[]): boolean {
  const h = host.toLowerCase();
  return domains.some((d) => h === d || h.endsWith(`.${d}`));
}

function verifiedAction(key: string, value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (key === "uber_eats_url" && hostIs(url.hostname, ["ubereats.com"]) && url.pathname.includes("/store/")) {
      return "Uber Eats";
    }
    if (key === "opentable_url" && hostIs(url.hostname, OPENTABLE_DOMAINS) && url.pathname.startsWith("/r/")) {
      return "OpenTable";
    }
  } catch {
    return null;
  }
  return null;
}

function linkAction(key: string, value: string) {
  if (!value.trim()) return undefined;
  const action = verifiedAction(key, value);
  return (
    <span className="inline-flex items-center gap-2">
      {action ? <span>{action}</span> : null}
      <OpenLink href={value} />
    </span>
  );
}

function ChannelLabelIcon({
  logo,
  Icon,
}: {
  logo?: string;
  Icon?: LucideIcon;
}) {
  if (logo) {
    // Static brand SVG beside the provider name — next/image adds nothing here.
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={logo} alt="" aria-hidden className="h-4 w-4 shrink-0" />
    );
  }
  if (Icon) {
    return <Icon className="text-muted-foreground h-4 w-4 shrink-0" />;
  }
  return null;
}

function statNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number.parseFloat(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/** A count in a small box: English as it always read ("950", "1.2K",
 *  "3.4M"); another language in its own short form ("1,2 mil", "1,2 mil").
 *  MESITA-5955. */
function compactCount(n: number, language: string): string {
  if (language === "en") {
    if (n < 1_000) return n.toLocaleString("en-US");
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    return `${(n / 1_000).toFixed(1)}K`;
  }
  const locale = dateLocale(language);
  if (n < 1_000) return n.toLocaleString(locale);
  return new Intl.NumberFormat(locale, { notation: "compact", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);
}

/** The number a link earns, in its own box beside it (Pato, MESITA-3401 and
 *  MESITA-3404: "two boxes per line … in their own boxes, not floating in
 *  the parent box"). The box shows even with no number, a muted "—", so the
 *  three rows keep one width. Update Reviews fills the numbers. HALF THE ROW
 *  (Pato, MESITA-3433: "the left must be 50% and right 50%"): flex-1 beside
 *  the field's flex-1; a fixed 128/168px box until then. Its words and
 *  numbers read in the console's language (MESITA-5955). */
function ChannelStat({ channel, place }: { channel: keyof AdminPlace; place: AdminPlace }) {
  const t = useT();
  const { language } = useLanguage();
  const locale = dateLocale(language);
  const decimals = (x: number, digits: number) =>
    x.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  let body: ReactNode = null;
  let spoken = "";
  if (channel === "google_maps_url") {
    const stars = statNum(place.google_stars_overall);
    const count = statNum(place.google_review_count);
    if (stars != null || count != null) {
      spoken = [
        stars != null ? t("profile.googleRating", { stars: decimals(stars, 1) }) : null,
        count != null ? t("profile.reviewCount", { count, n: count.toLocaleString(locale) }) : null,
      ].filter(Boolean).join(", ");
      body = (
        <>
          {stars != null ? (
            <span className="text-foreground inline-flex items-center gap-1 font-semibold">
              {decimals(stars, 1)}
              <Star className="fill-foreground text-foreground h-3.5 w-3.5" aria-hidden />
            </span>
          ) : null}
          {count != null ? (
            <span className="truncate">
              {t("profile.reviewsShort", { count, n: compactCount(count, language) })}
            </span>
          ) : null}
        </>
      );
    }
  } else if (channel === "foursquare_url") {
    const score = statNum(place.foursquare_popularity);
    if (score != null) {
      spoken = t("profile.foursquareScore", { score: decimals(score, 3) });
      body = (
        <>
          <span className="text-foreground font-semibold">{decimals(score, 3)}</span>
          <span className="truncate">{t("profile.scoreWord")}</span>
        </>
      );
    }
  } else if (channel === "instagram_url" || channel === "facebook_url") {
    const n = statNum(channel === "instagram_url" ? place.instagram_followers_count : place.facebook_followers);
    if (n != null) {
      spoken = t("profile.followersSpoken", { network: channel === "instagram_url" ? "Instagram" : "Facebook", n: n.toLocaleString(locale) });
      body = (
        <>
          <span className="text-foreground font-semibold">{compactCount(n, language)}</span>
          <span className="truncate">{t("profile.followersWord", { count: n })}</span>
        </>
      );
    }
  } else {
    return null;
  }
  return (
    <span
      role="img"
      aria-label={spoken || t("profile.noNumber")}
      title={spoken || undefined}
      className="bg-muted/60 border-border/60 text-muted-foreground flex h-10 min-w-0 flex-1 items-center gap-1.5 overflow-hidden rounded-xl border px-3.5 text-sm whitespace-nowrap tabular-nums"
    >
      {body ?? <span className="text-muted-foreground/60">—</span>}
    </span>
  );
}

// Price is Google-Places inferred — read-only. Filled $ + dimmed remainder
// plus the numeric band already implied by price_level + currency.
function PriceDisplay({
  level,
  currency,
}: {
  level: number | null | undefined;
  currency: string | null | undefined;
}) {
  const name = priceLevelName(level);
  if (name == null || level == null) {
    return <span className="text-muted-foreground">—</span>;
  }
  const n = Math.min(MAX_PRICE_LEVEL, Math.round(level));
  const range = formatPlacePriceRange(level, currency);
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <span className="font-semibold tracking-wide">
        <span className="text-foreground">{"$".repeat(n)}</span>
        <span className="text-muted-foreground/40">
          {"$".repeat(MAX_PRICE_LEVEL - n)}
        </span>
      </span>
      <span className="text-muted-foreground">{name}</span>
      {range ? <span className="text-muted-foreground">{range}</span> : null}
    </span>
  );
}

/** THE TIMEZONE UNDER HOURS (Pato, MESITA-3437: "in business profile mention
 *  timezone too"): the times are the place's local times, so the card says
 *  which zone, "America/Monterrey (CST)". No zone, the plain line. In the
 *  console's language (MESITA-5955); the zone's short name stays the
 *  runtime's English abbreviation, as the zone id does. */
function hoursSubtitle(timezone: string | null, t: TFunction): string {
  if (!timezone) return t("profile.hoursSubtitle");
  let short = "";
  try {
    short =
      new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "short" })
        .formatToParts(new Date())
        .find((p) => p.type === "timeZoneName")?.value ?? "";
  } catch {
    return t("profile.hoursSubtitle");
  }
  return t("profile.hoursSubtitleZone", { zone: `${timezone.replace(/_/g, " ")}${short ? ` (${short})` : ""}` });
}

function locationAddress(place: AdminPlace): string {
  return (
    googleFormattedAddress(place.google_address) ||
    place.address?.trim() ||
    "—"
  );
}

/** `more`: the day's later ranges (14:00–17:00, then 19:00–23:00). */
type DayHours = { closed: boolean; open: string; close: string; more: { open: string; close: string }[] };
// Address is deliberately absent: it is native (Google/Enricher-sourced) and
// admin-web-update-place does not accept it — Location renders read-only.
type Form = {
  /** The Mesita name → place_profiles.name (MESITA-2828). Blank ⇒ the place follows Google. */
  name: string;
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
function placeToForm(v: AdminPlace): Form {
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
  for (const c of CHANNELS) channels[c.key as string] = str(v[c.key]);
  return {
    name: v.name ?? "",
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

// Build a partial business-update-place patch for one Place box.
// Empty strings become null so a cleared field actually clears.
type PlaceBox = "basics" | "time" | "channels";

function boxToPatch(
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
    const changed = (k: "name" | "description" | "tags" | "family_keys") =>
      !saved || !sliceEqual(f[k], saved[k]);
    // An empty name clears it → the place follows google_name again.
    const name = f.name.trim().slice(0, limits.placeNameMax);
    return {
      id,
      ...(changed("name") ? { name: name.length > 0 ? name : null } : {}),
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
      patch[c.key as string] = nz(f.channels[c.key as string]);
    return patch;
  }
  throw new Error(`unknown Place box: ${String(box)}`);
}

function sliceEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** `staff`: read by the Google Reviews card (Google's id is staff-only). */
export function PlaceSection({ place, staff = false }: { place: AdminPlace; staff?: boolean }) {
  const { savePending, profile, setPlace } = usePlaceContext();
  const t = useT();
  const { language } = useLanguage();
  // Basics' Reset (MESITA-2829): hand an operator-owned field back to Enrich.
  const [resetting, setResetting] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const owned = new Set(place.operator_fields ?? []);
  const resetField = async (field: OperatorField) => {
    setResetting(field);
    setResetError(null);
    const r = await attempt(updatePlace({ id: place.id, reset_fields: [field] }));
    setResetting(null);
    if (r.ok) setPlace((prev) => ({ ...prev, operator_fields: r.data.place.operator_fields ?? [] }));
    else setResetError(r.error);
  };
  const resetControl = (field: OperatorField) =>
    owned.has(field) ? (
      <span className="inline-flex items-center gap-2">
        <span className="text-muted-foreground type-meta">Enrich keeps it</span>
        <button
          type="button"
          className="text-primary type-meta font-medium underline-offset-4 hover:underline disabled:opacity-50"
          disabled={savePending || resetting !== null}
          onClick={() => void resetField(field)}
        >
          {resetting === field ? "Resetting…" : "Reset"}
        </button>
      </span>
    ) : undefined;
  const limits = profile.fieldLimits;
  const [form, setForm] = useState<Form>(() => placeToForm(place));
  const [saved, setSaved] = useState<Form>(form);

  const dirtyBasics = useMemo(
    () =>
      !sliceEqual(
        {
          name: form.name,
          description: form.description,
          tags: form.tags.join(","),
          family_keys: form.family_keys.join(","),
        },
        {
          name: saved.name,
          description: saved.description,
          tags: saved.tags.join(","),
          family_keys: saved.family_keys.join(","),
        },
      ),
    [
      form.name,
      form.description,
      form.tags,
      form.family_keys,
      saved.name,
      saved.description,
      saved.tags,
      saved.family_keys,
    ],
  );
  const dirtyTime = useMemo(
    () => !sliceEqual(form.hours, saved.hours),
    [form.hours, saved.hours],
  );
  const dirtyChannels = useMemo(
    () =>
      !sliceEqual(
        { channels: form.channels, phone: form.phone },
        { channels: saved.channels, phone: saved.phone },
      ),
    [form.channels, form.phone, saved.channels, saved.phone],
  );
  const placeDirty = dirtyBasics || dirtyTime || dirtyChannels;

  // Four boxes, ONE patch. Only the dirty ones contribute, so a save never
  // rewrites columns nobody touched — which matters for Basics in particular,
  // where re-sending an untouched `description` would count as an operator
  // overwrite of Enricher output.
  useSectionSaver(
    "place",
    placeDirty,
    () => {
      const parts: Record<string, unknown>[] = [];
      // A half-typed time would save the day as closed (MESITA-4900).
      const half = dirtyTime
        ? DAYS.find((d) => !form.hours[d].closed && [form.hours[d], ...form.hours[d].more].some((r) => !r.open || !r.close))
        : undefined;
      if (half) {
        return { kind: "invalid" as const, error: t("profile.hoursBothTimes", { day: weekdayName(half, language) }) };
      }
      if (dirtyBasics) parts.push(boxToPatch("basics", form, place.id, limits, saved));
      if (dirtyTime) parts.push(boxToPatch("time", form, place.id, limits));
      if (dirtyChannels)
        parts.push(boxToPatch("channels", form, place.id, limits));
      if (parts.length === 0) return { kind: "clean" as const };
      return {
        kind: "patch" as const,
        patch: Object.assign({}, ...parts) as Record<string, unknown>,
      };
    },
    (fresh) => {
      const next = placeToForm(fresh);
      setForm(next);
      setSaved(next);
    },
    () => {
      const next = placeToForm(place);
      setForm(next);
      setSaved(next);
    },
  );

  const anyPending = savePending;

  const set = <K extends keyof Form>(k: K, val: Form[K]) =>
    setForm((f) => ({ ...f, [k]: val }));
  const setChannel = (key: string, val: string) =>
    setForm((f) => ({ ...f, channels: { ...f.channels, [key]: val } }));
  const setDay = (d: Day, patch: Partial<DayHours>) =>
    setForm((f) => ({
      ...f,
      hours: { ...f.hours, [d]: { ...f.hours[d], ...patch } },
    }));

  return (
    // Masonry, not a grid: CSS columns pack the cards top-down, so a short
    // card never strands empty space beside a tall neighbour — columns don't
    // row-align by design (MESITA-399). Every card roots as a <section>
    // (SectionCard) and gets the gutter margin + break-inside-avoid via
    // [&>section]; the fixed photo dialog is a <div>, exempt and out of flow.
    // lg (not xl): admin content + sidebar rarely reaches 1280px of free width.
// Two columns at most (Pato, MESITA-3144: "make it max two columns, not 3";
// xl:columns-3 since MESITA-1558 is gone).
    <div className="columns-1 gap-4 pb-8 [&>section]:mb-4 [&>section]:break-inside-avoid [&>details]:mb-4 [&>details]:break-inside-avoid lg:columns-2 lg:gap-5 lg:pb-10 lg:[&>section]:mb-5 lg:[&>details]:mb-5">
      {/* Box order (MESITA-547 / MESITA-720 / MESITA-834 / MESITA-900;
          Basics, Location and Hours are separate cards — Pato, 2026-08-29):
          Basics → Photos → Profile picture (MESITA-3528) → Location → Hours → Links. Photos is the gallery
          editor again (MESITA-3504; gone since MESITA-2794).
          Google Reviews is the last card, one column like the rest (Pato,
          MESITA-3403: "google must be one column, not two").
          Menus is unwired (MESITA-2175). Mesita-internal cards live on Admin,
          Actions on Settings (MESITA-3236);
          Team on Controls; the reputation rail on Activity. */}
      <SectionCard
        icon={<StorefrontIcon size={20} />}
        title="Basics"
        subtitle={t("profile.aboutSubtitle")}
      >
        {/* The seven Basics rows, in Pato's order (2026-10-27, "things to
            save": Google Name · Google Price · Google Category · Mesita Name ·
            Mesita Families · Mesita Presentation · Mesita Tags). One list, so
            a reorder or a restored row is one edit. One field per row.
            Mesita name, families, presentation and tags are the operator's to
            edit; an edit sticks through Enrich until its Reset (MESITA-2829,
            families since MESITA-2893). */}
        <div className="mt-5 grid gap-4">
          {[
            <ReadField key="google-name" label="Google name" auto boxed>
              {(place.google_name ?? "").trim() || "—"}
            </ReadField>,
            <ReadField key="google-price" label="Google price" auto boxed>
              <PriceDisplay level={place.price_level} currency={place.currency} />
            </ReadField>,
            <PlaceGoogleCategoriesField key="google-category" />,
            <TextField
              key="name"
              label="Mesita name"
              labelRight={resetControl("name")}
              value={form.name}
              onChange={(x) => set("name", x.slice(0, limits.placeNameMax))}
              maxLength={limits.placeNameMax}
              disabled={anyPending}
              placeholder={(place.google_name ?? "").trim() || undefined}
            />,
            <PlaceFamilyField
              key="families"
              labelRight={resetControl("family_keys")}
              value={form.family_keys}
              onChange={(families) =>
                set("family_keys", families.slice(0, limits.familiesPerPlaceMax))
              }
              disabled={anyPending}
            />,
            <TextArea
              key="presentation"
              label="Mesita presentation"
              labelRight={
                <span className="inline-flex items-center gap-3">
                  {resetControl("description")}
                  <span className="text-muted-foreground type-label tabular-nums">
                    {form.description.length} / {limits.descriptionMax}
                  </span>
                </span>
              }
              value={form.description}
              onChange={(x) =>
                set("description", x.slice(0, limits.descriptionMax))
              }
              rows={7}
              maxLength={limits.descriptionMax}
              disabled={anyPending}
            />,
            <PlaceMesitaTagsField
              key="tags"
              labelRight={resetControl("tags")}
              value={form.tags}
              onChange={(tags) => set("tags", tags.slice(0, limits.tagsPerPlaceMax))}
              disabled={anyPending}
            />,
          ]}
          {resetError ? (
            <p role="alert" className="text-destructive text-sm">
              {resetError}
            </p>
          ) : null}
        </div>
      </SectionCard>

      <PhotosCard place={place} staff={staff} />

      <ProfilePictureCard place={place} />

      <SectionCard
        icon={<MapPinIcon size={20} />}
        title="Location"
        subtitle={t("profile.locationSubtitle")}
      >
        <div className="mt-5 grid gap-4">
          <ReadField label="Google Place ID" auto boxed>
            {place.google_place_id?.trim() ? place.google_place_id : "—"}
          </ReadField>
          <ReadField label="Google Address" auto boxed>
            {locationAddress(place)}
          </ReadField>
          {/* Google Place ID and Google Address are Google's canonical
              location; the Mesita Zone is Mesita's, inferred by the
              Description step's LLM on every Create and Enrich, and the
              fact the place header draws after the category (MESITA-2937). */}
          <ReadField label="Mesita Zone" auto boxed>
            {place.zone?.trim() ? place.zone : "—"}
          </ReadField>
        </div>
        {place.lat != null && place.lng != null ? (
          <div className="border-border/60 mt-4 overflow-hidden rounded-xl border">
            <iframe
              src={`https://maps.google.com/maps?q=${place.lat},${place.lng}&z=15&output=embed`}
              title={`Map of ${place.name}`}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              className="block h-[160px] w-full border-0"
            />
          </div>
        ) : null}
      </SectionCard>

      <SectionCard
        icon={<ClockIcon size={20} />}
        title="Hours"
        subtitle={hoursSubtitle(place.timezone, t)}
      >
        <div className="border-border/60 divide-border/60 mt-5 divide-y overflow-hidden rounded-xl border">
          {DAYS.map((d) => {
            const h = form.hours[d];
            return (
              <div
                key={d}
                className={
                  "flex items-center gap-3 px-3.5 py-2.5 transition " +
                  (h.closed ? "bg-muted/30" : "")
                }
              >
                <span
                  className={
                    "w-20 shrink-0 text-sm font-medium capitalize " +
                    (h.closed ? "text-muted-foreground/70" : "")
                  }
                >
                  {d}
                </span>
                {h.closed ? (
                  <span className="text-muted-foreground/70 flex-1 text-xs italic">
                    Closed
                  </span>
                ) : (
                  <div className="flex flex-1 flex-wrap items-center gap-2">
                    <input
                      type="time"
                      aria-label={`${d} opens`}
                      value={h.open}
                      disabled={anyPending}
                      onChange={(e) => setDay(d, { open: e.target.value })}
                      className="bg-muted/60 border-border/60 focus:border-ring/60 focus:bg-card focus:ring-ring/10 h-8 rounded-lg border px-2 text-sm tabular-nums outline-none transition focus:ring-4"
                    />
                    <span className="text-muted-foreground text-xs">–</span>
                    <input
                      type="time"
                      aria-label={`${d} closes`}
                      value={h.close}
                      disabled={anyPending}
                      onChange={(e) => setDay(d, { close: e.target.value })}
                      className="bg-muted/60 border-border/60 focus:border-ring/60 focus:bg-card focus:ring-ring/10 h-8 rounded-lg border px-2 text-sm tabular-nums outline-none transition focus:ring-4"
                    />
                    {h.more.map((r, i) => (
                      <span key={i} className="flex basis-full flex-wrap items-center gap-2">
                        {(["open", "close"] as const).map((end) => (
                          <input
                            key={end}
                            type="time"
                            value={r[end]}
                            disabled={anyPending}
                            aria-label={`${d} ${end === "open" ? "opens" : "closes"}, shift ${i + 2}`}
                            onChange={(e) =>
                              setDay(d, { more: h.more.map((x, j) => (j === i ? { ...x, [end]: e.target.value } : x)) })
                            }
                            className="bg-muted/60 border-border/60 focus:border-ring/60 focus:bg-card focus:ring-ring/10 h-8 rounded-lg border px-2 text-sm tabular-nums outline-none transition focus:ring-4"
                          />
                        ))}
                        <button
                          type="button"
                          disabled={anyPending}
                          aria-label={`Remove ${d} shift ${i + 2}`}
                          onClick={() => setDay(d, { more: h.more.filter((_, j) => j !== i) })}
                          className="text-muted-foreground hover:text-foreground text-xs font-medium disabled:opacity-50"
                        >
                          Remove
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  role="switch"
                  aria-checked={!h.closed}
                  aria-label={`${d} ${h.closed ? "closed" : "open"}`}
                  disabled={anyPending}
                  // Re-enabling a day must never surface empty --:-- inputs:
                  // seed the 9-to-9 default when no range was kept around.
                  onClick={() =>
                    setDay(
                      d,
                      h.closed
                        ? {
                            closed: false,
                            open: h.open || "09:00",
                            close: h.close || "21:00",
                          }
                        : { closed: true },
                    )
                  }
                  className={
                    "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition disabled:opacity-50 " +
                    (h.closed ? "bg-border" : "bg-pink-gradient")
                  }
                >
                  <span
                    className={
                      "absolute h-4 w-4 rounded-full bg-white shadow transition " +
                      (h.closed ? "translate-x-0.5" : "translate-x-4")
                    }
                  />
                </button>
              </div>
            );
          })}
        </div>
      </SectionCard>

      <SectionCard
        icon={<GlobeIcon size={20} />}
        title="Links"
      >
        {/* One column, one list — links and contacts are all just channels;
            no sub-grouping. grid-cols-1 (minmax(0,1fr)) bounds the column so a
            long unbreakable URL truncates instead of blowing the card wider
            than its masonry column. */}
        <div className="mt-5 grid grid-cols-1 gap-3.5">
          {CHANNELS.map((c) => {
            const val = form.channels[c.key as string] ?? "";
            const mark = (
              <ChannelLabelIcon logo={c.logo} Icon={c.Icon} />
            );
            if (c.readOnly) {
              return (
                <ReadField
                  key={c.key as string}
                  label={c.label}
                  icon={mark}
                  boxed
                  auto
                  labelRight={val.trim() ? <OpenLink href={val} /> : undefined}
                  trailing={<ChannelStat channel={c.key} place={place} />}
                >
                  {val.trim() ? (
                    <span className="min-w-0 truncate">{val}</span>
                  ) : (
                    "—"
                  )}
                </ReadField>
              );
            }
            if (c.key === "whatsapp_url") {
              // WhatsApp is a PHONE, not a link — same flag + dial-code picker
              // as Phone. Storage stays a wa.me URL (the update EF validates it
              // as a URL and consumers open it), so we convert on the edge:
              // PhoneField parses the digits out of the stored wa.me URL and we
              // re-wrap its E.164 output. Empty number clears the channel.
              return (
                <PhoneField
                  key={c.key as string}
                  label={c.label}
                  icon={mark}
                  value={val}
                  onChange={(full) =>
                    setChannel(
                      c.key as string,
                      full ? `https://wa.me/${full.replace(/\D/g, "")}` : "",
                    )
                  }
                  placeholder="81 8378 2164"
                  disabled={anyPending}
                />
              );
            }
            return (
              <TextField
                key={c.key as string}
                label={c.label}
                icon={mark}
                labelRight={linkAction(c.key as string, val)}
                trailing={<ChannelStat channel={c.key} place={place} />}
                value={val}
                onChange={(x) => setChannel(c.key as string, x)}
                placeholder="https://…"
                disabled={anyPending}
              />
            );
          })}
          {/* Country code is mandatory (the update EF rejects phones without
              +CC) — the flag picker bakes it in, so the field only asks for
              the local number. */}
          <PhoneField
            label="Phone"
            labelRight={
              form.phone.trim() ? (
                <OpenLink href={`tel:${form.phone.replace(/\s+/g, "")}`} />
              ) : undefined
            }
            value={form.phone}
            onChange={(x) => set("phone", x)}
            placeholder="81 8378 2164"
            disabled={anyPending}
          />
        </div>
      </SectionCard>

      <ReviewsSummary staff={staff} />
    </div>
  );
}
