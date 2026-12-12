"use client";

import { type ReactNode, useMemo, useState, useSyncExternalStore } from "react";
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
import { INPUT_BASE, OpenLink, PhoneField } from "@/components/ui/manage";
import { Switch } from "@/components/ui/config";
import { PILL_ROW_CLASS, PillSelect, pillClass } from "@/components/shell/PerformanceTabs";
import { cn } from "@/lib/utils";
import { FromNote, PlainCard, SettingsCard, SettingsRow } from "../SettingsRows";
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

/** Profile's boxes, one shown at a time. An address may name one (#reviews). */
const VIEWS = [
  ["basics", "Basics"],
  ["photos", "Photos"],
  ["location", "Location"],
  ["hours", "Hours"],
  ["links", "Links"],
  ["reviews", "Reviews"],
] as const satisfies readonly (readonly [string, string])[];
type View = (typeof VIEWS)[number][0];
const VIEW_OPTIONS = VIEWS.map(([k, l]): [View, string] => [k, l]);

const onHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};
const readHash = () => window.location.hash.slice(1);

/** A day's row: day · times · switch; on a phone the times drop under. */
const HOURS_ROW = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 px-4 sm:px-6 md:grid-cols-[11rem_minmax(0,1fr)_4rem]";

/** The Basics fields an operator may own (MESITA-2829, families MESITA-2893). */
type OperatorField = "description" | "tags" | "family_keys";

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

/** The number a link earns, on a quiet line under it (MESITA-6781; its own
 *  box beside it since MESITA-3401). Update Reviews fills the numbers. Its
 *  words and numbers read in the console's language (MESITA-5955). */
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
  if (!body) return null;
  return (
    <span role="img" aria-label={spoken} title={spoken} className="text-muted-foreground mt-1.5 flex items-center gap-1.5 text-[0.8125rem] tabular-nums">
      {body}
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
// business-place-update does not accept it — Location renders read-only.
type Form = {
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
  const hash = useSyncExternalStore(onHash, readHash, () => "");
  const [picked, setPicked] = useState<View | null>(null);
  const view: View = picked ?? VIEWS.find(([k]) => k === hash)?.[0] ?? "basics";
  const limits = profile.fieldLimits;
  const [form, setForm] = useState<Form>(() => placeToForm(place));
  const [saved, setSaved] = useState<Form>(form);

  const dirtyBasics = useMemo(
    () =>
      !sliceEqual(
        {
          description: form.description,
          tags: form.tags.join(","),
          family_keys: form.family_keys.join(","),
        },
        {
          description: saved.description,
          tags: saved.tags.join(","),
          family_keys: saved.family_keys.join(","),
        },
      ),
    [
      form.description,
      form.tags,
      form.family_keys,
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

  // Three boxes, ONE patch. Only the dirty ones contribute, so a save never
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
    // One box at a time behind a row of pills (MESITA-6781, Pato's canvas; a
    // two-column masonry of every box until then). Every box stays mounted, so
    // a draft survives a pill and the one Save still sends them all.
    // Order: Basics · Photos (with the Profile picture, MESITA-3528) ·
    // Location · Hours · Links · Reviews.
    <div className="flex flex-col">
      <div className="mb-4 sm:mb-6">
        <nav aria-label="Profile" className={cn(PILL_ROW_CLASS, "md:inline-flex")}>
          {VIEWS.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={k === view} onClick={() => setPicked(k)} className={pillClass(k === view)}>
              {label}
            </button>
          ))}
        </nav>
        <PillSelect dark label="Profile section" className="md:hidden" value={view} options={VIEW_OPTIONS} onPick={setPicked} />
      </div>

      <div hidden={view !== "basics"}>
        {/* The six Basics rows, in Pato's order (2026-10-27): Google name ·
            price · category · Mesita families · presentation · tags. The name
            is Google's and nobody edits it (MESITA-6669). Families,
            presentation and tags are the operator's to edit; an edit sticks
            through Enrich until its Reset (MESITA-2829, families since
            MESITA-2893). */}
        <SettingsCard title="Basics" sub={t("profile.aboutSubtitle")}>
          <SettingsRow label="Google name" action={<FromNote />}>
            {(place.google_name ?? "").trim() || "—"}
          </SettingsRow>
          <SettingsRow label="Google price" action={<FromNote />}>
            <PriceDisplay level={place.price_level} currency={place.currency} />
          </SettingsRow>
          <PlaceGoogleCategoriesField />
          <PlaceFamilyField
            labelRight={resetControl("family_keys")}
            value={form.family_keys}
            onChange={(families) => set("family_keys", families.slice(0, limits.familiesPerPlaceMax))}
            disabled={anyPending}
          />
          <SettingsRow label="Mesita presentation" className="sm:items-start">
            <textarea
              aria-label="Mesita presentation"
              value={form.description}
              onChange={(e) => set("description", e.target.value.slice(0, limits.descriptionMax))}
              rows={5}
              maxLength={limits.descriptionMax}
              disabled={anyPending}
              className={INPUT_BASE + " px-3.5 py-2.5 leading-relaxed"}
            />
            <p className="text-muted-foreground mt-1.5 flex flex-wrap items-center gap-x-3 text-[0.8125rem] tabular-nums">
              {form.description.length} / {limits.descriptionMax}
              {resetControl("description")}
            </p>
          </SettingsRow>
          <PlaceMesitaTagsField
            labelRight={resetControl("tags")}
            value={form.tags}
            onChange={(tags) => set("tags", tags.slice(0, limits.tagsPerPlaceMax))}
            disabled={anyPending}
          />
          {resetError ? (
            <li role="alert" className="text-destructive px-4 py-3 text-sm sm:px-6">
              {resetError}
            </li>
          ) : null}
        </SettingsCard>
      </div>

      <div hidden={view !== "photos"} className="flex flex-col gap-4 sm:gap-6">
        <PhotosCard place={place} staff={staff} />
        <ProfilePictureCard place={place} />
      </div>

      <div hidden={view !== "location"}>
        <PlainCard title="Location" sub={t("profile.locationSubtitle")}>
          {/* The address and Place ID are Google's; the zone is Mesita's,
              inferred on every Create and Enrich (MESITA-2937). */}
          <ul className="@container divide-hairline border-hairline divide-y border-t">
            <SettingsRow label="Google address" action={<FromNote />}>
              {locationAddress(place)}
            </SettingsRow>
            <SettingsRow label="Google Place ID" action={<FromNote />}>
              <span className="break-all">{place.google_place_id?.trim() || "—"}</span>
            </SettingsRow>
            <SettingsRow label="Mesita zone" action={<FromNote whose="Mesita" />}>
              {place.zone?.trim() || "—"}
            </SettingsRow>
          </ul>
          {place.lat != null && place.lng != null ? (
            <iframe
              src={`https://maps.google.com/maps?q=${place.lat},${place.lng}&z=15&output=embed`}
              title={`Map of ${place.name}`}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              className="border-hairline block h-80 w-full border-0 border-t"
            />
          ) : null}
        </PlainCard>
      </div>

      <div hidden={view !== "hours"}>
        <PlainCard title="Hours" sub={hoursSubtitle(place.timezone, t)}>
          <div aria-hidden className={cn(HOURS_ROW, "bg-thead border-hairline text-muted-foreground hidden border-t py-3 text-[0.8125rem] font-medium md:grid")}>
            <span>Day</span>
            <span className="grid grid-cols-2 gap-3">
              <span>Opens</span>
              <span>Closes</span>
            </span>
            <span className="text-right">Open</span>
          </div>
          <div className="divide-hairline border-hairline divide-y border-t">
            {DAYS.map((d) => {
              const h = form.hours[d];
              const ranges = [{ open: h.open, close: h.close }, ...h.more];
              const setRange = (i: number, patch: Partial<{ open: string; close: string }>) =>
                i === 0 ? setDay(d, patch) : setDay(d, { more: h.more.map((x, j) => (j === i - 1 ? { ...x, ...patch } : x)) });
              return (
                <div key={d} className={cn(HOURS_ROW, "py-3.5")}>
                  <span className="text-[0.9375rem] font-semibold">{weekdayName(d, "en")}</span>
                  <span className="col-span-2 row-start-2 flex flex-col gap-2 md:col-span-1 md:row-start-auto">
                    {h.closed ? (
                      <span className="text-muted-foreground flex h-10 items-center text-sm">Closed</span>
                    ) : (
                      ranges.map((r, i) => (
                        <span key={i} className="grid grid-cols-2 gap-3">
                          {(["open", "close"] as const).map((end) => (
                            <span key={end} className="flex min-w-0 items-center gap-2">
                              <input
                                type="time"
                                value={r[end]}
                                disabled={anyPending}
                                aria-label={`${d} ${end === "open" ? "opens" : "closes"}${i > 0 ? `, shift ${i + 1}` : ""}`}
                                onChange={(e) => setRange(i, { [end]: e.target.value })}
                                className={INPUT_BASE + " h-10 max-w-40 px-3 tabular-nums"}
                              />
                              {i > 0 && end === "close" ? (
                                <button
                                  type="button"
                                  disabled={anyPending}
                                  aria-label={`Remove ${d} shift ${i + 1}`}
                                  onClick={() => setDay(d, { more: h.more.filter((_, j) => j !== i - 1) })}
                                  className="text-muted-foreground hover:text-foreground text-xs font-medium disabled:opacity-50"
                                >
                                  Remove
                                </button>
                              ) : null}
                            </span>
                          ))}
                        </span>
                      ))
                    )}
                  </span>
                  <span className="col-start-2 row-start-1 flex justify-end md:col-start-auto md:row-start-auto">
                    <Switch
                      on={!h.closed}
                      pending={anyPending}
                      label={`${weekdayName(d, "en")} open`}
                      // Re-enabling a day must never surface empty --:-- inputs:
                      // seed the 9-to-9 default when no range was kept around.
                      onClick={() =>
                        setDay(d, h.closed ? { closed: false, open: h.open || "09:00", close: h.close || "21:00" } : { closed: true })
                      }
                    />
                  </span>
                </div>
              );
            })}
          </div>
        </PlainCard>
      </div>

      <div hidden={view !== "links"}>
        <SettingsCard title="Links" sub={t("profile.linksSubtitle")}>
          {CHANNELS.map((c) => {
            const key = c.key as string;
            const val = form.channels[key] ?? "";
            return (
              <SettingsRow
                key={key}
                label={
                  <span className="inline-flex items-center gap-2">
                    <ChannelLabelIcon logo={c.logo} Icon={c.Icon} />
                    {c.label}
                  </span>
                }
                action={val.trim() ? c.readOnly ? <OpenLink href={val} /> : linkAction(key, val) : undefined}
              >
                {c.readOnly ? (
                  <span className="block truncate">{val.trim() || "—"}</span>
                ) : c.key === "whatsapp_url" ? (
                  // WhatsApp is a PHONE, not a link: the same flag and dial-code
                  // picker as Phone. Storage stays a wa.me URL (the update EF
                  // validates it as a URL and consumers open it), so the edge
                  // converts. An empty number clears the channel.
                  <PhoneField
                    bare
                    label={c.label}
                    value={val}
                    onChange={(full) => setChannel(key, full ? `https://wa.me/${full.replace(/\D/g, "")}` : "")}
                    placeholder="81 8378 2164"
                    disabled={anyPending}
                  />
                ) : (
                  <input
                    aria-label={c.label}
                    value={val}
                    onChange={(e) => setChannel(key, e.target.value)}
                    placeholder="https://…"
                    disabled={anyPending}
                    className={INPUT_BASE + " h-11 px-3.5"}
                  />
                )}
                <ChannelStat channel={c.key} place={place} />
              </SettingsRow>
            );
          })}
          {/* Country code is mandatory (the update EF rejects phones without
              +CC): the flag picker bakes it in. */}
          <SettingsRow label="Phone" action={form.phone.trim() ? <OpenLink href={`tel:${form.phone.replace(/\s+/g, "")}`} /> : undefined}>
            <PhoneField bare label="Phone" value={form.phone} onChange={(x) => set("phone", x)} placeholder="81 8378 2164" disabled={anyPending} />
          </SettingsRow>
        </SettingsCard>
      </div>

      <div hidden={view !== "reviews"}>
        <ReviewsSummary staff={staff} />
      </div>
    </div>
  );
}
