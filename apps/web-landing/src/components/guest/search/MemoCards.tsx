"use client";

import { CalendarCheck, ChevronRight, Clock, MapPin } from "lucide-react";

import { SizedImage } from "@mesita/place-profile";

import { useT } from "@/i18n/useT";
import type { MemoPlace } from "@/lib/api/memo";
import type { Place } from "@/lib/api/places";
import { cardPhoto } from "@/lib/place-placeholder";
import { placeHref } from "@/lib/place-route";
import { useCapabilities } from "@/lib/use-capabilities";
import { cn } from "@/lib/utils";
import { openAppDialog } from "../app/open-app-dialogs";
import { SeenBeacon } from "@/components/guest/home/SeenBeacon";
import { PlaceOpenLine } from "../home/place-facts";

// Memo's cards on Discover (MemoPanel.tsx draws the chat): the start before
// the first question, and the places an answer names.

const TRY = [
  ["near", MapPin],
  ["open", Clock],
  ["book", CalendarCheck],
] as const;

export const RING =
  "focus-visible:ring-primary outline-none focus-visible:ring-2";
const CARD =
  "bg-card border-hairline shrink-0 overflow-hidden rounded-ds-lg border";

/** A place's own words as the cards' facts read them. */
const asPlace = (p: MemoPlace) =>
  ({
    id: p.id,
    slug: p.slug ?? p.id,
    name: p.name,
    hours: p.hours,
    timezone: p.timezone,
  }) as Place;

function Photo({ src, className }: { src: string | null; className: string }) {
  return (
    <span
      className={cn(
        "bg-muted relative block w-full overflow-hidden",
        className,
      )}
    >
      {src ? (
        <SizedImage
          src={src}
          size="card"
          alt=""
          fill
          sizes="480px"
          className="object-cover"
        />
      ) : null}
    </span>
  );
}

/** The answer's first place: the photo, its facts, and the two things to do. */
export function BigPlace({
  place,
  onOpen,
}: {
  place: MemoPlace;
  onOpen: (href: string) => void;
}) {
  const t = useT();
  const href = placeHref(place.slug || place.id);
  const line = [place.kind, place.address].filter(Boolean).join(" · ");
  // Reservations hidden (MESITA-7700): no Reserve on Memo's card either.
  const caps = useCapabilities();
  const reserves = caps.reservations && place.takes_reservations !== false;
  const button = cn(
    "flex min-h-[46px] items-center justify-center gap-2 rounded-ds-md px-3 text-[15px] font-semibold transition active:scale-[0.98]",
    RING,
  );
  return (
    <article className={CARD} data-memo-place>
      <SeenBeacon placeId={place.id} source="memo" />
      {place.photo ? (
        <button
          type="button"
          tabIndex={-1}
          aria-hidden
          onClick={() => onOpen(href)}
          className="block w-full"
        >
          <Photo src={place.photo} className="h-[252px]" />
        </button>
      ) : null}
      <div className="flex flex-col gap-4 px-4 pt-4 pb-4">
        <div className="flex flex-col">
          <h3 className="text-[17px] leading-[26px] font-bold break-words">
            {place.name}
          </h3>
          {line ? (
            <span className="text-muted-foreground text-[15px]/5">{line}</span>
          ) : null}
          <PlaceOpenLine place={asPlace(place)} className="text-[15px]/5" />
        </div>
        <div
          className={cn("grid gap-3", reserves ? "grid-cols-2" : "grid-cols-1")}
        >
          <button
            type="button"
            onClick={() => onOpen(href)}
            className={cn(button, "bg-fill text-foreground hover:opacity-80")}
          >
            {t("guest.memo.seePlace")}
          </button>
          {reserves ? (
            <button
              type="button"
              onClick={() => openAppDialog("reserve", place.name)}
              aria-label={t("home.card.reserveInApp", { place: place.name })}
              className={cn(
                button,
                "bg-[var(--action-reserve)] text-[var(--action-reserve-foreground)] hover:opacity-90",
              )}
            >
              <CalendarCheck
                className="size-[18px]"
                strokeWidth={2.25}
                aria-hidden
              />
              {t("common.label.reserve")}
            </button>
          ) : null}
        </div>
      </div>
    </article>
  );
}

/** The other places of an answer: one card of rows, each opens its place. */
export function OtherPlaces({
  places,
  onOpen,
}: {
  places: MemoPlace[];
  onOpen: (href: string) => void;
}) {
  return (
    <div className={cn(CARD, "divide-hairline divide-y")}>
      {places.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => onOpen(placeHref(p.slug || p.id))}
          className={cn(
            "hover:bg-muted flex w-full items-center gap-3 py-3 pr-4 pl-3 text-left",
            RING,
            "focus-visible:ring-inset",
          )}
          data-memo-place
        >
          <SeenBeacon placeId={p.id} source="memo" />
          <span className="rounded-ds-sm size-14 shrink-0 overflow-hidden">
            <Photo src={p.photo} className="h-full" />
          </span>
          <span className="min-w-0 flex-1 text-[15px]/5">
            <span className="block truncate text-[15px] font-semibold">
              {p.name}
            </span>
            {p.kind || p.address ? (
              <span className="text-muted-foreground block truncate">
                {p.kind || p.address}
              </span>
            ) : null}
            <PlaceOpenLine place={asPlace(p)} />
          </span>
          <ChevronRight
            className="text-muted-foreground size-[18px] shrink-0"
            strokeWidth={2}
            aria-hidden
          />
        </button>
      ))}
    </div>
  );
}

/** Before the first question: three questions, and a place that is
 *  open on the map right now (none open, no card). */
export function MemoStart({
  near,
  disabled,
  onPick,
  onOpen,
}: {
  near: Place | null;
  disabled: boolean;
  onPick: (words: string) => void;
  onOpen: (href: string) => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-1 flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h3 className="text-[28px] leading-9 font-bold tracking-[-0.015em]">
          {t("guest.memo.title")}
        </h3>
        <p className="text-muted-foreground">{t("guest.memo.line")}</p>
      </div>
      <div className={cn(CARD, "divide-hairline divide-y")}>
        {TRY.map(([key, Icon]) => (
          <button
            key={key}
            type="button"
            disabled={disabled}
            onClick={() => onPick(t(`guest.memo.try.${key}`))}
            className={cn(
              "hover:bg-muted flex min-h-[54px] w-full items-center gap-4 pr-4 pl-4 text-left text-[15px] font-semibold",
              RING,
              "focus-visible:ring-inset",
            )}
          >
            <Icon className="size-5 shrink-0" strokeWidth={2} aria-hidden />
            <span className="flex-1">{t(`guest.memo.try.${key}`)}</span>
            <ChevronRight
              className="text-muted-foreground size-[18px] shrink-0"
              strokeWidth={2}
              aria-hidden
            />
          </button>
        ))}
      </div>
      {near ? (
        <section className="flex min-h-60 flex-1 flex-col gap-3 md:max-h-[420px]">
          <h3 className="leading-[22px] font-bold">{t("guest.memo.around")}</h3>
          <button
            type="button"
            onClick={() => onOpen(placeHref(near.slug || near.id))}
            className={cn(CARD, RING, "flex min-h-0 flex-1 flex-col text-left")}
            data-memo-near
          >
            <SeenBeacon placeId={near.id} source="memo" />
            <Photo src={cardPhoto(near) ?? null} className="min-h-0 flex-1" />
            <span className="block w-full px-4 pt-3 pb-4 text-[15px]/5">
              <span className="block truncate text-base leading-[22px] font-bold">
                {near.name}
              </span>
              {near.category_label ? (
                <span className="text-muted-foreground block truncate">
                  {near.category_label}
                </span>
              ) : null}
              <PlaceOpenLine place={near} />
            </span>
          </button>
        </section>
      ) : null}
    </div>
  );
}
