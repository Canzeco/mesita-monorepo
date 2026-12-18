"use client";

import Link from "next/link";
import { FacebookLogo, GoogleMapsMark, InstagramLogo, SizedImage } from "@mesita/place-profile";
import { toAmPm } from "@mesita/place-profile/lib/place-time";

import { useT } from "@/i18n/useT";
import { enrichPlaceOverview } from "@/lib/adapters/enrich-overview";
import type { Place } from "@/lib/api/places";
import { cardPhoto, placePlaceholder } from "@/lib/place-placeholder";
import { placeHref } from "@/lib/place-route";
import { cn, formatCompactCount } from "@/lib/utils";

import { cardFacts } from "../home/place-card";
import { placeFactLine, placeOpenFact } from "../home/place-facts";
import { SearchRowButtons } from "./SearchRowButtons";

/** A Search row's grey line, NO DISTANCE (MESITA-6609, Pato 2026-12-10: "en
 *  mapa no tienen que tener distancia"): Home's one board formatter with the
 *  distance left out, `kind · $`. The map already says where the place is. */
export function searchFactLine(place: Place): string | null {
  return placeFactLine({ ...place, distance_km: null });
}

// ONE PLACE IN DISCOVER'S PLACES COLUMN: A SQUARE, HALF PHOTO, HALF DETAILS
// (MESITA-7397, Pato 2026-12-18: "the place items must be squared, 50% for
// image and 50% for context"; led by its photo since MESITA-7105). Every card
// has the same rows, whatever the place knows about itself:
// - the top half is the photo, edge to edge, with nothing on it;
// - the name, `kind · area`, then Open or Closed with its hour and the price,
//   one line each, cut short rather than wrapped. A line with nothing to say
//   keeps its height. No distance (MESITA-6609), no Google stars (MESITA-6801);
// - Google's reviews, Instagram's and Facebook's followers in three equal
//   gray boxes, each centred (SocialNumbers; Pato, MESITA-7410). A number we
//   don't have is a dash beside a grey logo;
// - Reserve · Discounts +X%, 40px (SearchRowButtons `big`).
// The bottom half needs 176px, so a card of 354px or more fits it all.
// All but the buttons is one link that selects the place and opens it; the
// buttons never do. The selected place's card wears an ink ring.

/** The card, square. SearchListPanel's loading card reads these too. */
export const CARD = "@container bg-card flex aspect-square flex-col overflow-hidden rounded-[20px] border border-[#ebebeb]";
/** The photo, edge to edge: half the card. */
export const PHOTO_H = "h-[50cqw] shrink-0";
/** Under the photo: 14px at the sides. */
export const CARD_BODY = "flex min-h-0 flex-1 flex-col justify-between px-3.5 pt-3 pb-2";
/** The buttons, 14px from the card's sides. */
export const CARD_FOOT = "shrink-0 px-3.5 pb-3";
/** The name and its two lines. */
export const CARD_LINES = "flex min-w-0 flex-col gap-px";

/** The three numbers' row, on the buttons' 8px gap. */
export const SOCIAL_ROW = "grid grid-cols-3 gap-2";
/** One number's box: 36px, light gray, the buttons' corners. */
export const SOCIAL_BOX = "h-9 min-w-0 rounded-[10px]";

/** Google's reviews, Instagram's and Facebook's followers, a box each: the
 *  logo and the number, centred; the word is for screen readers. */
function SocialNumbers({ place }: { place: Place }) {
  const t = useT();
  const followers = (n: number | null | undefined) =>
    typeof n === "number" && n > 0 ? formatCompactCount(n) : null;
  const items = [
    { name: "Google", logo: <GoogleMapsMark />, value: cardFacts(place).reviews, word: t("home.card.reviews") },
    {
      name: "Instagram",
      logo: <InstagramLogo tiny />,
      value: followers(place.instagram_followers_count),
      word: t("home.card.followers"),
    },
    {
      name: "Facebook",
      logo: <FacebookLogo tiny />,
      value: followers(place.facebook_followers),
      word: t("home.card.followers"),
    },
  ];
  return (
    <span className={cn(SOCIAL_ROW, "text-sm leading-5")} data-row-social>
      {items.map((item) => (
        <span key={item.name} className={cn(SOCIAL_BOX, "flex items-center justify-center gap-1.5 bg-[#f2f2f2]")}>
          <span className={cn("shrink-0", item.value === null && "opacity-50 grayscale")}>{item.logo}</span>
          <span className="sr-only">{item.name}</span>
          <span className={item.value === null ? "text-muted-foreground" : "text-foreground font-bold"}>
            {item.value ?? "–"}
          </span>
          <span className="sr-only">{item.word}</span>
        </span>
      ))}
    </span>
  );
}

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
  const price = enrichPlaceOverview(place).price_range?.replace(/ per person$/i, "") ?? facts.price;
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
      <Link
        href={target}
        onClick={() => onSelect(place)}
        aria-current={selected ? "true" : undefined}
        className="focus-visible:ring-primary flex min-h-0 flex-1 flex-col rounded-t-[19px] outline-none focus-visible:ring-2 focus-visible:ring-inset"
      >
        <span className={cn("bg-muted relative block overflow-hidden", PHOTO_H)}>
          {photo ? (
            <SizedImage src={photo} size="card" alt="" fill sizes="400px" className="object-cover object-[center_30%]" />
          ) : (
            <span
              aria-hidden
              className={cn(
                "text-muted-foreground flex h-full items-center justify-center leading-none select-none",
                placeholder.kind === "emoji" ? "text-6xl" : "text-4xl font-bold tracking-tight",
              )}
            >
              {placeholder.kind === "emoji" ? placeholder.emoji : placeholder.text}
            </span>
          )}
        </span>
        <span className={CARD_BODY}>
          <span className={cn(CARD_LINES, "text-muted-foreground text-sm leading-5")}>
            <span className="text-foreground truncate text-lg leading-[22px] font-bold tracking-[-0.01em]">
              {place.name}
            </span>
            <span className="h-5 truncate" data-row-facts>
              {what}
            </span>
            <span className="h-5 truncate" data-row-open>
              {open ? (
                <>
                  <span className={cn("font-semibold", open.open ? "text-fact-open" : "text-fact-closed")}>
                    {t(open.open ? "common.label.open" : "common.label.closed")}
                  </span>
                  {open.tail ? `${open.open ? " " : " · "}${toAmPm(t(`common.label.${open.tail.key}`, { when: open.tail.when }))}` : null}
                </>
              ) : null}
              {open && price ? " · " : null}
              {price}
            </span>
          </span>
          <SocialNumbers place={place} />
        </span>
      </Link>
      <SearchRowButtons place={place} big className={CARD_FOOT} />
    </li>
  );
}
