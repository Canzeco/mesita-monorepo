"use client";

import Link from "next/link";
import { isPremierPlace, SizedImage } from "@mesita/place-profile";
import { toAmPm } from "@mesita/place-profile/lib/place-time";

import { useT } from "@/i18n/useT";
import { enrichPlaceOverview } from "@/lib/adapters/enrich-overview";
import type { Place } from "@/lib/api/places";
import { cardPhoto, placePlaceholder } from "@/lib/place-placeholder";
import { placeHref } from "@/lib/place-route";
import { cn } from "@/lib/utils";

import { cardFacts } from "../home/place-card";
import { placeFactLine, placeOpenFact } from "../home/place-facts";
import { SeenBeacon } from "../home/SeenBeacon";
import { PremierPill } from "../home/offer-button";
import { SearchRowButtons } from "./SearchRowButtons";

/** A Search row's grey line, NO DISTANCE (MESITA-6609, Pato 2026-12-10: "en
 *  mapa no tienen que tener distancia"): Home's one board formatter with the
 *  distance left out, `kind · $`. The map already says where the place is. */
export function searchFactLine(place: Place): string | null {
  return placeFactLine({ ...place, distance_km: null });
}

// ONE PLACE IN DISCOVER'S PLACES COLUMN: A WIDE ROW, PHOTO LEFT, DETAILS RIGHT
// (MESITA-7438, Pato 2026-12-18: "do the items more rectangular to save
// vertical space. do them horizontal. image at the left"; the square of
// MESITA-7397 is gone). Every card has the same rows, whatever the place
// knows about itself:
// - at the left the photo, 132px wide (192px from lg), the card's height,
//   running to the card's left, top and bottom edges, with nothing on it
//   (MESITA-7450, Pato 2026-12-18: "see how to make image bigger … while
//   keeping left image right contents");
// - the name, `kind · area`, then Open or Closed with its hour and the price,
//   one line each, cut short rather than wrapped. A line with nothing to say
//   keeps its height. No distance (MESITA-6609), no Google stars (MESITA-6801);
// - Reserve, black, 40px, the details' full width, and directly under it the
//   bonus buttons with its width, height and corner: "+20% Buy Bonus" green,
//   "+50% Bid Bonus" blue, halves when both, only what the place really
//   offers (SearchRowButtons `big`; MESITA-7673, Pato 2026-12-22). No Google,
//   Instagram or Facebook numbers on a card: those are the place profile's;
// - a Premier place wears a pink pill beside its name, never on the photo.
// About 190px tall, and from lg, where the column is 520px, 216px (Pato,
// MESITA-7439: "catalog wider and taller"). The whole card is
// one link (the name's, stretched over it) that selects the place and opens
// it; the buttons sit above it and never do. The selected place's card wears
// an ink ring.

/** The card, a row, one height whether or not the place has a bonus row:
 *  12 + 64 + 8 + 40 + 8 + 40 + 12 = 184 (216 from lg). SearchListPanel's
 *  loading card reads these too. */
export const CARD =
  "bg-card relative flex min-h-[184px] overflow-hidden rounded-(--ds-radius-xl) border border-[var(--tile-line,var(--ds-separator))] lg:min-h-[216px]";
/** The photo, at the left: 132px wide (192px from lg), the card's height,
 *  to the card's edge (the card clips it to its corners). */
export const PHOTO =
  "w-[132px] shrink-0 self-stretch rounded-none lg:w-[192px]";
/** At the photo's right: the lines and the buttons, in the
 *  card's padding (the photo has none). */
export const CARD_BODY =
  "flex min-w-0 flex-1 flex-col justify-between gap-2 p-3 lg:p-4";
/** The buttons, above the card's link. */
export const CARD_FOOT = "relative z-10";
/** The name and its two lines. */
export const CARD_LINES = "flex min-w-0 flex-col gap-px";

export function SearchListRow({
  place,
  selected,
  onSelect,
}: {
  place: Place;
  selected: boolean;
  onSelect: (place: Place) => void;
}) {
  const t = useT();
  const target = placeHref(place.slug || place.id);
  const photo = cardPhoto(place);
  const placeholder = placePlaceholder(place);
  const facts = cardFacts(place);
  const price =
    enrichPlaceOverview(place).price_range?.replace(/ per person$/i, "") ??
    facts.price;
  const what = [facts.kind, place.zone].filter(Boolean).join(" · ");
  const open = placeOpenFact(place);
  // A soft navigation: the @place slot intercepts it and the place opens
  // over Discover, which stays mounted (MESITA-7302).
  return (
    <li
      data-row-card
      data-place-id={place.id}
      data-selected={selected || undefined}
      className={cn(CARD, "shrink-0", selected && "ring-foreground ring-2")}
    >
      <SeenBeacon placeId={place.id} source="search" />
      <span
        aria-hidden
        className={cn("bg-muted relative block overflow-hidden", PHOTO)}
      >
        {photo ? (
          <SizedImage
            src={photo}
            size="card"
            alt=""
            fill
            sizes="(min-width: 1024px) 192px, 132px"
            className="object-cover object-[center_30%]"
          />
        ) : (
          <span
            className={cn(
              "text-muted-foreground flex h-full items-center justify-center leading-none select-none",
              placeholder.kind === "emoji"
                ? "text-[34px]/[41px]"
                : "text-[22px]/7 font-bold tracking-tight",
            )}
          >
            {placeholder.kind === "emoji"
              ? placeholder.emoji
              : placeholder.text}
          </span>
        )}
      </span>
      <span className={CARD_BODY}>
        <span
          className={cn(
            CARD_LINES,
            "text-ds-ink text-[15px] leading-5 font-medium",
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <Link
              href={target}
              onClick={() => onSelect(place)}
              aria-current={selected ? "true" : undefined}
              className="text-foreground focus-visible:after:ring-primary min-w-0 truncate text-[17px] leading-[22px] font-bold tracking-[-0.01em] outline-none after:absolute after:inset-0 after:rounded-(--ds-radius-lg) focus-visible:after:ring-2"
            >
              {place.name}
            </Link>
            {isPremierPlace(place) ? <PremierPill /> : null}
          </span>
          <span className="h-5 truncate" data-row-facts>
            {what}
          </span>
          <span className="h-5 truncate" data-row-open>
            {open ? (
              <>
                <span
                  className={cn(
                    "font-semibold",
                    open.open ? "text-fact-open" : "text-fact-closed",
                  )}
                >
                  {t(open.open ? "common.label.open" : "common.label.closed")}
                </span>
                {open.tail
                  ? `${open.open ? " " : " · "}${toAmPm(t(`common.label.${open.tail.key}`, { when: open.tail.when }))}`
                  : null}
              </>
            ) : null}
            {open && price ? " · " : null}
            {price}
          </span>
        </span>
        <SearchRowButtons place={place} big className={CARD_FOOT} />
      </span>
    </li>
  );
}
