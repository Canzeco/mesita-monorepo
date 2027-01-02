"use client";

import type { LucideIcon } from "lucide-react";
import {
  ArrowUpRight,
  CalendarCheck,
  Compass,
  Globe,
  MessageCircle,
  Navigation,
  Phone,
} from "lucide-react";
import type { PlaceDetail } from "@mesita/place-profile";
import {
  CHANNEL_FACEBOOK,
  CHANNEL_INSTAGRAM,
  CHANNEL_WHATSAPP,
} from "@mesita/place-profile/lib/channel-icons";

import { usePlaceCopy, type PlaceCopy } from "./copy";
import { PlaceSubpage } from "./PlaceSubpage";

// CONTACT, a page at /place/<id>/contact (MESITA-4111; on the web since
// MESITA-6437). The rows are the phone's (apps/mobile place-contact.tsx):
// WhatsApp, Call, Instagram, Website, then Facebook, OpenTable, Uber Eats and
// Google Maps, only those the place has, and only over a safe link. Rows on
// hairlines with rounded tiles (the Design canvas, MESITA-6948). In the wide
// window they are boxes, two across, never one row a screen wide (MESITA-8176).

/** OpenTable's country sites. */
const OPENTABLE = [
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
  "opentable.sg",
  "opentable.hk",
  "opentable.ae",
  "opentable.com.tw",
] as const;

/** SAFE LINKS ONLY (MESITA-5994): an https address and nothing else; a plain
 *  http one is opened as https. A row that names its service opens only that
 *  service's host, exactly or as a subdomain. Anything else hides the row. */
function safeLink(
  url: string,
  domains?: readonly string[],
  path?: (pathname: string) => boolean,
): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url.trim().replace(/^http:\/\//i, "https://"));
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password)
    return null;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (
    domains &&
    !domains.some((domain) => host === domain || host.endsWith(`.${domain}`))
  )
    return null;
  if (path && !path(parsed.pathname)) return null;
  return parsed.href;
}

/** The phone row's tel: link: the digits and a leading + alone. */
function telLink(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  return /\d{3,}/.test(digits) ? `tel:${digits}` : null;
}

function hostOf(url: string, t: PlaceCopy): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return t("contactWebsiteSub");
  }
}

type ContactRow = {
  key: string;
  Icon: LucideIcon;
  /** The service's own coloured mark, drawn instead of the glyph. */
  mark?: string;
  label: string;
  sub: string | null;
  url: string | null;
};

function contactRows(
  place: PlaceDetail,
  t: PlaceCopy,
): (ContactRow & { url: string })[] {
  const { channels } = place;
  const openTable = place.reservations?.opentable_url;
  const uberEats = place.reservations?.uber_eats_url;
  const mapsUrl = place.reviews_maps?.google_maps_url;
  const candidates: (ContactRow | null)[] = [
    channels.whatsapp_url
      ? {
          key: "wa",
          Icon: MessageCircle,
          mark: CHANNEL_WHATSAPP,
          label: "WhatsApp",
          sub: t("contactWhatsappSub"),
          url: safeLink(channels.whatsapp_url, ["wa.me", "whatsapp.com"]),
        }
      : null,
    place.phone
      ? {
          key: "phone",
          Icon: Phone,
          label: t("call"),
          sub: place.phone,
          url: telLink(place.phone),
        }
      : null,
    channels.instagram_url
      ? {
          key: "ig",
          Icon: Globe,
          mark: CHANNEL_INSTAGRAM,
          label: "Instagram",
          sub: t("contactInstagramSub"),
          url: safeLink(channels.instagram_url, ["instagram.com"]),
        }
      : null,
    channels.website_url
      ? {
          key: "web",
          Icon: Globe,
          label: t("website"),
          sub: hostOf(channels.website_url, t),
          url: safeLink(channels.website_url),
        }
      : null,
    channels.facebook_url
      ? {
          key: "fb",
          Icon: Globe,
          mark: CHANNEL_FACEBOOK,
          label: "Facebook",
          sub: null,
          url: safeLink(channels.facebook_url, [
            "facebook.com",
            "fb.com",
            "fb.me",
          ]),
        }
      : null,
    openTable
      ? {
          key: "ot",
          Icon: CalendarCheck,
          label: "OpenTable",
          sub: null,
          url: safeLink(openTable, OPENTABLE, (p) => p.startsWith("/r/")),
        }
      : null,
    uberEats
      ? {
          key: "eats",
          Icon: Navigation,
          label: "Uber Eats",
          sub: null,
          url: safeLink(uberEats, ["ubereats.com"], (p) =>
            p.includes("/store/"),
          ),
        }
      : null,
    mapsUrl
      ? {
          key: "maps",
          Icon: Compass,
          label: "Google Maps",
          sub: null,
          url: safeLink(mapsUrl, ["google.com", "google.com.mx", "goo.gl"]),
        }
      : null,
  ];
  return candidates.flatMap((row) =>
    row?.url ? [{ ...row, url: row.url }] : [],
  );
}

export function PlaceContactPage({
  place,
  placeRef,
}: {
  place: PlaceDetail;
  placeRef: string;
}) {
  const t = usePlaceCopy();
  const rows = contactRows(place, t);
  return (
    <PlaceSubpage
      title={t("contact")}
      placeName={place.name}
      placeRef={placeRef}
    >
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-3 px-4 py-2 lg:py-6">
        {rows.length > 0 ? (
          <ul className="divide-ds-separator rounded-ds-lg border-ds-separator bg-ds-paper divide-y overflow-hidden border lg:grid lg:grid-cols-2 lg:gap-3 lg:divide-y-0 lg:rounded-none lg:border-0 lg:bg-transparent">
            {rows.map((row) => {
              const external = !row.url.startsWith("tel:");
              return (
                <li
                  key={row.key}
                  className="lg:rounded-ds-lg lg:border-ds-separator lg:bg-ds-paper lg:overflow-hidden lg:border"
                >
                  <a
                    href={row.url}
                    {...(external
                      ? { target: "_blank", rel: "noopener noreferrer" }
                      : {})}
                    className="hover:bg-ds-fill focus-visible:bg-ds-fill flex w-full items-center gap-4 px-4 py-3 text-left transition outline-none"
                  >
                    <span
                      className={`rounded-ds-md flex size-10 shrink-0 items-center justify-center ${row.key === "phone" ? "bg-ds-fill text-ds-ink" : "bg-ds-fill text-ds-ink"}`}
                    >
                      {row.mark ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={row.mark}
                          alt=""
                          aria-hidden
                          className="size-[22px]"
                        />
                      ) : (
                        <row.Icon
                          className="size-[19px]"
                          strokeWidth={2}
                          aria-hidden
                        />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="text-ds-ink block truncate text-ds-subhead font-bold">
                        {row.label}
                      </span>
                      {row.sub ? (
                        <span className="text-ds-muted block truncate text-ds-footnote">
                          {row.sub}
                        </span>
                      ) : null}
                    </span>
                    <ArrowUpRight
                      className="text-ds-muted size-4 shrink-0"
                      strokeWidth={2.2}
                      aria-hidden
                    />
                  </a>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="border-border bg-card text-muted-foreground rounded-ds-md border px-4 py-6 text-center text-ds-subhead">
            {t("contactNone")}
          </p>
        )}
      </div>
    </PlaceSubpage>
  );
}
