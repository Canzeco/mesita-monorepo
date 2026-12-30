"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Clock } from "lucide-react";
import { useLiveOpenState } from "./ten-minute-clock";
import { usePlaceProfileT } from "../../i18n";

import type { PlaceActions } from "../../actions";
import type { PlaceDetail } from "../../place-detail";
import { buildUberDropoffUrl } from "../../lib/uber-link";
import { cn } from "../../lib/cn";
import { formatDistanceKm } from "../../lib/format";
import { toAmPm } from "../../lib/place-time";
import { PLACE_BODY_CLASS, PLACE_MAP_WAIT_CLASS } from "../../lib/ui";
import { PLACE_BUTTON_CLASS } from "../../lib/ui";

import { GoogleMapsMark } from "../BrandLogos";
import { Box } from "./box";
import { WIDE } from "./wide";
import { CHANNEL_UBER_BADGE } from "../../lib/channel-icons";

const noSubscribe = () => () => {};

/** Google's embed, unseen until it loads so the box's green shows instead of
 *  its blank page (MESITA-4803). THE 700ms: Google reports load on its own grey
 *  canvas, about 150ms before tiles and 600ms before the pin settles (MESITA-4809). Drawn in the browser only: a load that
 *  finished before hydration would never fire `onLoad`. */
function MapEmbed({ src, title }: { src: string; title: string }) {
  const inBrowser = useSyncExternalStore(noSubscribe, () => true, () => false);
  const [loaded, setLoaded] = useState(false);
  if (!inBrowser) return null;
  return (
    <iframe
      src={src}
      title={title}
      loading="lazy"
      referrerPolicy="no-referrer-when-downgrade"
      onLoad={() => setLoaded(true)}
      className={cn(
        "pointer-events-none h-full w-full border-0 transition-opacity duration-200",
        loaded ? "opacity-100 delay-700" : "opacity-0",
      )}
      tabIndex={-1}
      aria-hidden
    />
  );
}

// ── 6. Location ─────────────────────────────────────────────────────────

export function LocationBox({
  place,
  onOpenLink,
  wide = false,
}: {
  place: PlaceDetail;
  onOpenLink?: PlaceActions["onOpenLink"];
  /** Beside Hours: the map takes the height left, the two buttons stack. */
  wide?: boolean;
}) {
  const t = usePlaceProfileT();
  const hasGeo =
    typeof place.lat === "number" &&
    Number.isFinite(place.lat) &&
    typeof place.lng === "number" &&
    Number.isFinite(place.lng);
  // Nothing to point at, nothing to draw: no address, no coordinates and no
  // Maps link leave the Location box (and its Maps/Uber buttons) out.
  if (!place.address && !hasGeo && !place.reviews_maps.google_maps_url) {
    return null;
  }
  const mapsUrl =
    place.reviews_maps.google_maps_url ??
    `https://maps.google.com/?q=${encodeURIComponent(place.address)}`;
  // decision: Pato — Ask Uber must open a working ride deep link with the
  // place as dropoff (name + address + lat/lng when present). Legacy
  // m.uber.com/ul/?action=setPickup often fails to prefill destination.
  const uberUrl = buildUberDropoffUrl(place);
  const embedUrl = hasGeo
    ? `https://maps.google.com/maps?q=${place.lat},${place.lng}&z=16&output=embed`
    : null;
  return (
    <Box
      title={t("wordLocation")}
      right={
        place.distance_km != null && place.distance_km > 0
          ? formatDistanceKm(place.distance_km)
          : undefined
      }
    >
      {/* A REAL MAP, SHORT (Pato, MESITA-2643: "in location keep the map,
          just make it shorter"). Google's keyless embed centred on the
          place's coordinates, 144px, inert inside the card (no scroll trap);
          the whole map is a tap through to Google Maps. MESITA-2636 had
          removed the drawn purple grid, which was never a map. No
          coordinates, no map. */}
      {embedUrl ? (
        <div className={cn("border-border relative h-36 overflow-hidden rounded-ds-lg border", PLACE_MAP_WAIT_CLASS, wide && WIDE.map)}>
          <MapEmbed key={embedUrl} src={embedUrl} title={t("wordMapOf", { name: place.name })} />
          <OutboundLink
            url={mapsUrl}
            onOpenLink={onOpenLink}
            className="absolute inset-0"
          >
            <span className="sr-only">{t("wordOpenInMaps", { place: place.name })}</span>
          </OutboundLink>
        </div>
      ) : null}
      {place.address ? <p className={PLACE_BODY_CLASS}>{place.address}</p> : null}
      <div className={cn("grid grid-cols-2 gap-2", wide && WIDE.stacked)}>
        <OutboundLink
          url={mapsUrl}
          onOpenLink={onOpenLink}
          className={cn(PLACE_BUTTON_CLASS, "bg-muted text-foreground hover:bg-muted/70")}
        >
          {/* The header's red G tile, not the red pin (MESITA-2688). */}
          <GoogleMapsMark />
          Google Maps
        </OutboundLink>
        <OutboundLink
          url={uberUrl}
          onOpenLink={onOpenLink}
          className={cn(PLACE_BUTTON_CLASS, "bg-muted text-foreground hover:bg-muted/70")}
        >
          {/* decision: Pato — Uber badge = black bg + white letters */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={CHANNEL_UBER_BADGE}
            alt=""
            aria-hidden
            className="h-4 w-auto shrink-0"
          />
          {t("wordAskUber")}
        </OutboundLink>
      </div>
    </Box>
  );
}

// ── Hours ───────────────────────────────────────────────────────────────

/** Full weekday name in the place timezone — matches hours_table.day. */
function todayWeekdayLabel(tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      weekday: "long",
    }).format(new Date());
  } catch {
    // A zone Intl rejects: no "today", never the device's weekday.
    return "";
  }
}

/** One week row: 32px at 12px, the place scale's meta size (MESITA-3316,
 *  Pato: "make the hours smaller"; 44px at 14px from MESITA-2636): the week
 *  table is secondary, the facts row up top already says Open until X. Read
 *  here and by the skeleton's bones (MESITA-3379; they stayed 44px when the
 *  rows shrank). The today fill is the caller's add. */
/** A day of the week: the Score box's row (Pato, MESITA-3434: "it doesn't
 *  look design standardized with respect to the other boxes"), 14px, split by
 *  the list's hairlines; 32px rows in an outlined table until then. */
export const HOURS_ROW_CLASS =
  "flex min-w-0 items-center justify-between gap-3 py-2 text-ds-subhead first:pt-0 last:pb-0";

/** "13:00–22:00" → "1 PM–10 PM": the rows read on the same 12-hour clock as
 *  the Now row. Only the display changes; the stored range stays 24-hour. */
const rangeAmPm = (range: string) =>
  range.replace(/\d{1,2}:\d{2}/g, (t) => toAmPm(t));

function HoursDayRow({
  row,
  today,
}: {
  row: { day: string; range: string };
  today: string;
}) {
  // decision: Pato — full weekday on the stacked Hours card (short Mon/Tue
  // was only for the old cramped 2-col side-by-side layout).
  const isToday = row.day === today;
  const closed = row.range.toLowerCase() === "closed";
  return (
    <li
      className={HOURS_ROW_CLASS}
      data-today={isToday ? "" : undefined}
    >
      <span
        className={cn(
          "shrink-0",
          isToday ? "text-foreground font-semibold" : "text-muted-foreground",
        )}
      >
        {row.day}
      </span>
      <span
        className={cn(
          "min-w-0 truncate text-right tabular-nums",
          closed
            ? "text-muted-foreground"
            : isToday
              ? "font-semibold text-foreground"
              : "text-foreground",
        )}
      >
        {rangeAmPm(row.range)}
      </span>
    </li>
  );
}

export function HoursBox({ place }: { place: PlaceDetail }) {
  const live = useLiveOpenState(place);
  const t = usePlaceProfileT();
  // decision: Pato — Hours below Location (full-width stack); keep timezone
  // No timezone, no "today": the device's day can be the wrong one.
  //
  // THE BOX IS "HOURS" (Pato, MESITA-2685: "call that box hours or something
  // like that … time feels too weird"). It is the week table only: the
  // "Open · until X" line lives in the facts row up top (Pato, MESITA-2911:
  // "don't show that … open until x"). With no weekly hours it draws nothing
  // (Pato, MESITA-2700: "Hide a box entirely when it has nothing").
  if (place.hours_table.length === 0) return null;
  const today = place.timezone ? todayWeekdayLabel(place.timezone) : "";
  // TODAY'S STATUS LEADS THE BOX (Pato, MESITA-3343: "in hours, like
  // highlight the day or mention the day at the beginning, like the status,
  // like open or closed"): the header's own words, "Open until 4 AM" or
  // "Closed until 1 PM" (MESITA-3246), after today's name; the word in
  // green or red. Unknown hours draw no line.
  const untilAt = live.open_now ? live.closes_at : live.opens_at;
  // In the guest's language, the phone's words (MESITA-6456).
  const stateValue =
    live.open_now === null || live.open_now === undefined
      ? null
      : untilAt
        ? t(live.open_now ? "stateOpenUntil" : "stateClosedUntil", { time: toAmPm(untilAt) })
        : t(live.open_now ? "stateOpen" : "stateClosed");

  return (
    <Box title={t("wordHours")}>
      {/* IN THE GREY PANEL (Pato, MESITA-3440: "hours must go inside a gray
          box too ... what we did with presentation"): the AboutBox panel. */}
      <ul className="divide-border bg-muted divide-y rounded-ds-lg px-4 py-3" data-hours-week>
        {/* NOW IS THE FIRST ROW (Pato, MESITA-3436: "time must be on top of
            all days as an eighth row ... joined, same size, but with the text
            ... at the right, and in green"): the same row as the days, the
            state at the right, green when open and red when closed. The
            coloured chip above the list (MESITA-3368) left. */}
        {stateValue ? (
          <li className={HOURS_ROW_CLASS} data-hours-today>
            <span className="text-muted-foreground flex shrink-0 items-center gap-ds-sm">
              <Clock className="h-4 w-4 shrink-0" aria-hidden />
              {t("wordNow")}
            </span>
            <span
              className={cn(
                "min-w-0 truncate text-right font-semibold",
                live.open_now ? "text-ds-positive" : "text-ds-danger",
              )}
            >
              {stateValue}
            </span>
          </li>
        ) : null}
        {place.hours_table.map((row) => (
          <HoursDayRow key={row.day} row={row} today={today} />
        ))}
      </ul>
    </Box>
  );
}

export function OutboundLink({
  url,
  onOpenLink,
  className,
  children,
}: {
  url: string;
  onOpenLink?: PlaceActions["onOpenLink"];
  className: string;
  children: ReactNode;
}) {
  if (!onOpenLink) {
    return (
      <span aria-disabled="true" tabIndex={-1} className={className}>
        {children}
      </span>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      onClick={(event) => {
        if (
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          event.button !== 0
        ) {
          return;
        }
        event.preventDefault();
        onOpenLink(url);
      }}
    >
      {children}
    </a>
  );
}
