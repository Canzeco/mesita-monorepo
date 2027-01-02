"use client";

import { useEffect, useRef } from "react";
import { Heart, Share2 } from "lucide-react";
import Link from "next/link";
import { PremierRosette, SizedImage } from "@mesita/place-profile";
import { bonusPctWords } from "@mesita/place-profile/lib/offers";
import { isReservable } from "@mesita/place-profile/lib/place-profile-actions";

import type { Place } from "@/lib/api/places";
import { appBuyHref } from "@/lib/app-site";
import { cardPhoto, placePlaceholder } from "@/lib/place-placeholder";
import { placeHref } from "@/lib/place-route";
import { notePremierAd } from "@/lib/premier-ads";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

import { openAppDialog } from "../app/open-app-dialogs";
import { PlaceOpenLine } from "../home/place-facts";
import { PlaceTags, PriceAndKind } from "../home/place-tags";
import { PremierAdBeacon } from "../home/PremierAdBeacon";
import { SeenBeacon } from "../home/SeenBeacon";
import { usePlaceCopy } from "../place/copy";
import { useSharePlace } from "../place/use-share-place";
import { isPlainClick } from "./plain-click";
import { isLocated, placeKind } from "./search-pins";

// ONE PLACE IN THE GUIDE'S LIST (MESITA-8156, MESITA-8176): a rounded photo,
// the name, its price and kind, whether it is open, and at the right the
// Premier and Partner tags, one over the other. On a phone it has no button:
// they are on the place's card on the map.
//
// From md ONE ROW IS OPEN and the rest are slim (Pato, MESITA-8261). A slim
// row is a small photo, the name, the price, kind and zone, and the hours over
// "Prepay +20%". The open one is a large photo with a big name and the place's
// buttons: Reserve, Prepay, like and share. Premier is a seal by the name.
// The open row is the selected place, or the list's first while none is.
//
// The whole row is one link, the name's, stretched over it, so it opens in a
// new tab and crawlers follow it. On a computer (`selectFirst`) a click
// selects the place and shows its card on the map, and a click on the selected
// row opens it; Enter, any click on a phone, and a place with no point on the
// map open it at once.

/** A row and the loading row: 80px at least, a hairline between. */
export const PLACE_ROW =
  "border-ds-separator relative flex min-h-20 items-center gap-3 border-t py-2 first:border-t-0 md:mx-5 md:min-h-[88px] md:gap-4 md:border-t-0 md:border-b lg:mx-8";
export const ROW_FACE =
  "size-14 shrink-0 overflow-hidden rounded-ds-md md:h-16 md:w-[88px]";

const OPEN_ROW = "md:items-stretch md:gap-5 md:py-5 xl:gap-6";
const OPEN_FACE =
  "md:rounded-ds-xl md:h-auto md:min-h-[168px] md:w-36 lg:w-48 xl:w-64 min-[87.5rem]:min-h-[212px] min-[87.5rem]:w-76";

const BUTTON =
  "focus-visible:ring-ds-ink flex h-11 cursor-pointer items-center justify-center rounded-full px-5 text-[15px] leading-5 font-semibold whitespace-nowrap transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2";
const ICON_BUTTON =
  "text-ds-ink hover:bg-ds-fill focus-visible:ring-ds-ink flex size-11 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset";

/** The open row's buttons, over its stretched link; from md only. */
function OpenRowActions({ place }: { place: Place }) {
  const t = useT();
  const words = usePlaceCopy();
  const { onShare, sheet } = useSharePlace(place.name, place.slug || place.id);
  const { partner, pct } = placeKind(place);
  const prepay = `${t("guest.search.prepay")} ${bonusPctWords(pct)}`;
  return (
    <span className="relative z-20 mt-3 hidden flex-col items-start gap-1 self-start md:flex min-[87.5rem]:mt-4">
      <span className="flex flex-wrap gap-2 empty:hidden">
        {isReservable(place) ? (
          <button
            type="button"
            onClick={() => openAppDialog("reserve", place.name)}
            aria-label={t("home.card.reserveInApp", { place: place.name })}
            className={cn(BUTTON, "bg-ds-ink text-ds-on-dark")}
          >
            {t("common.label.reserve")}
          </button>
        ) : null}
        {partner ? (
          <a
            href={appBuyHref(place.id)}
            aria-label={t("home.card.creditsInApp", {
              words: prepay,
              place: place.name,
            })}
            className={cn(
              BUTTON,
              "bg-(--ds-buy-credits) text-(--ds-on-buy-credits)",
            )}
            data-prepay
          >
            {prepay}
          </a>
        ) : null}
      </span>
      <span className="-ml-3 flex">
        <button
          type="button"
          onClick={() => openAppDialog("like", place.name)}
          aria-label={t("guest.appAsk.likeTitle", { place: place.name })}
          className={ICON_BUTTON}
        >
          <Heart aria-hidden className="size-5" strokeWidth={2} />
        </button>
        <button
          type="button"
          onClick={onShare}
          aria-label={words("shareTitle", { place: place.name })}
          className={ICON_BUTTON}
        >
          <Share2 aria-hidden className="size-5" strokeWidth={2} />
        </button>
      </span>
      {sheet}
    </span>
  );
}

/** A slim row's hours, over the bonus where the place is a Partner. */
function SlimStatus({ place, className }: { place: Place; className: string }) {
  const t = useT();
  const { partner, pct } = placeKind(place);
  return (
    <span className={cn("max-md:hidden", className)}>
      <PlaceOpenLine place={place} />
      {partner ? (
        <span className="text-ds-status-green-ink font-semibold whitespace-nowrap">
          {t("guest.search.prepay")} {bonusPctWords(pct)}
        </span>
      ) : null}
    </span>
  );
}

export function SearchListRow({
  place,
  wide,
  selected,
  open,
  selectFirst,
  onSelect,
}: {
  place: Place;
  /** From md: a big photo. */
  wide: boolean;
  selected: boolean;
  /** From md: the one big row. */
  open: boolean;
  selectFirst: boolean;
  onSelect: (place: Place) => void;
}) {
  const t = useT();
  const { premier, partner } = placeKind(place);
  const zone = place.zone?.trim() || null;
  const photo = cardPhoto(place);
  const placeholder = placePlaceholder(place);
  // An ad slot (MESITA-4454): consumer-places-list marks it `ad: true`.
  const ad = place.ad === true;
  // A row clicked at the list's foot opens in sight. Only its own click does
  // it: a pin or a picked result never scrolls the list (MESITA-6801).
  const row = useRef<HTMLLIElement>(null);
  const clicked = useRef(false);
  useEffect(() => {
    if (open && clicked.current)
      row.current?.scrollIntoView({ block: "nearest" });
    clicked.current = false;
  }, [open]);
  return (
    <li
      ref={row}
      data-place-id={place.id}
      data-selected={selected || undefined}
      data-row-big={open || undefined}
      className={cn(
        PLACE_ROW,
        open && OPEN_ROW,
        selected &&
          "before:border-ds-ink before:rounded-ds-lg before:pointer-events-none before:absolute before:-inset-x-2 before:inset-y-0 before:z-10 before:border-2 md:before:hidden",
      )}
    >
      <PremierAdBeacon placeId={place.id} ad={ad} />
      <SeenBeacon placeId={place.id} source="search" />
      <span
        aria-hidden
        className={cn(ROW_FACE, "bg-ds-fill relative", open && OPEN_FACE)}
      >
        {photo ? (
          <SizedImage
            src={photo}
            // A stored photo comes in fixed sizes: the small one is plenty for
            // a phone's 56px.
            size={wide ? "card" : "thumb"}
            alt=""
            fill
            sizes={
              open
                ? "(min-width: 87.5rem) 304px, (min-width: 80rem) 256px, (min-width: 64rem) 192px, (min-width: 48rem) 144px, 56px"
                : "(min-width: 48rem) 88px, 56px"
            }
            className="object-cover"
          />
        ) : (
          <span
            className={cn(
              "text-ds-ink flex size-full items-center justify-center text-[20px] leading-none font-semibold select-none",
              open && "md:text-[48px]",
            )}
          >
            {placeholder.kind === "emoji"
              ? placeholder.emoji
              : placeholder.text}
          </span>
        )}
      </span>
      <span
        className={cn(
          "text-ds-muted flex min-w-0 flex-1 flex-col text-[13px] leading-[18px] md:text-[15px] md:leading-5",
          open && "md:justify-center",
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {/* A soft navigation: the @place slot intercepts it and the place
              opens over the Guide, which stays mounted (MESITA-7302). */}
          <Link
            href={placeHref(place.slug || place.id)}
            onClick={(e) => {
              const first = selectFirst && !selected && isLocated(place);
              // A new tab or window is the browser's own; `detail` is 0 when
              // the key, not the pointer, pressed it.
              const opens = !first || !isPlainClick(e) || e.detail === 0;
              if (opens && ad) notePremierAd(place.id, "tap");
              if (!first || !isPlainClick(e)) return;
              if (!opens) {
                e.preventDefault();
                clicked.current = true;
              }
              onSelect(place);
            }}
            aria-current={selected ? "true" : undefined}
            className={cn(
              "text-ds-ink focus-visible:after:ring-ds-ink after:rounded-ds-lg truncate text-[17px] leading-[22px] font-semibold outline-none after:absolute after:inset-0 focus-visible:after:ring-2 md:after:z-10",
              open &&
                "md:text-[20px] md:leading-[26px] md:font-bold min-[87.5rem]:text-[26px] min-[87.5rem]:leading-8 min-[87.5rem]:tracking-[-0.015em]",
            )}
          >
            {place.name}
          </Link>
          {premier ? (
            <span className="shrink-0 max-md:hidden">
              <PremierRosette
                decorative
                className="size-5"
                fill="var(--ds-tint)"
              />
              <span className="sr-only">{t("home.card.premierTag")}</span>
            </span>
          ) : null}
        </span>
        <PriceAndKind place={place} zone={zone} />
        <PlaceOpenLine place={place} className={cn(!open && "md:hidden")} />
        {open ? (
          <OpenRowActions place={place} />
        ) : (
          <SlimStatus
            place={place}
            className="flex gap-x-3 overflow-hidden xl:hidden"
          />
        )}
      </span>
      {open ? null : (
        <SlimStatus
          place={place}
          className="text-ds-muted hidden shrink-0 flex-col items-end text-[15px] leading-5 xl:flex"
        />
      )}
      <PlaceTags
        premier={premier}
        partner={partner}
        className="shrink-0 flex-col items-end md:hidden"
      />
    </li>
  );
}
