"use client";

// Profile › Links (MESITA-7019 split it out of PlaceSection.tsx).

import type { ReactNode } from "react";
import { Phone, Star, type LucideIcon } from "lucide-react";
import type { AdminPlace } from "../actions";
import { OpenLink, PhoneField, INPUT_BASE } from "@/components/ui/manage";
import { numberOrNull } from "@/lib/utils";
import { SettingsCard, SettingsRow } from "../SettingsRows";
import { useLanguage, useT } from "@/i18n/useT";
import { dateLocale } from "@/i18n/date-locale";
import { CHANNELS, type Form } from "./profile-form";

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

/** The number a link earns, on a quiet line under it (MESITA-6781). Update Reviews fills the numbers. Its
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
    const stars = numberOrNull(place.google_stars_overall);
    const count = numberOrNull(place.google_review_count);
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
    const score = numberOrNull(place.foursquare_popularity);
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
    const n = numberOrNull(channel === "instagram_url" ? place.instagram_followers_count : place.facebook_followers);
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

export function ProfileLinksCard({
  place,
  form,
  set,
  setChannel,
  anyPending,
}: {
  place: AdminPlace;
  form: Form;
  set: <K extends keyof Form>(k: K, val: Form[K]) => void;
  setChannel: (key: string, val: string) => void;
  anyPending: boolean;
}) {
  const t = useT();
  return (
    <SettingsCard title={t("profile.label.links")} sub={t("profile.linksSubtitle")}>
      {CHANNELS.map((c) => {
        const key = c.key;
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
      <SettingsRow
        // An icon, as every row above has one (Pato, 2026-12-20, MESITA-7499).
        label={
          <span className="inline-flex items-center gap-2">
            <ChannelLabelIcon Icon={Phone} />
            {t("profile.label.phone")}
          </span>
        }
        action={form.phone.trim() ? <OpenLink href={`tel:${form.phone.replace(/\s+/g, "")}`} /> : undefined}>
        <PhoneField bare label={t("profile.label.phone")} value={form.phone} onChange={(x) => set("phone", x)} placeholder="81 8378 2164" disabled={anyPending} />
      </SettingsRow>
    </SettingsCard>
  );
}
