"use client";

import Link from "next/link";
import {
  FacebookLogo,
  GoogleMapsMark,
  InstagramLogo,
  isPremierPlace,
  SizedImage,
} from "@mesita/place-profile";
import { toAmPm } from "@mesita/place-profile/lib/place-time";

import { useT } from "@/i18n/useT";
import { enrichPlaceOverview } from "@/lib/adapters/enrich-overview";
import type { Place } from "@/lib/api/places";
import { cardPhoto, placePlaceholder } from "@/lib/place-placeholder";
import { placeHref } from "@/lib/place-route";
import { cn, formatCompactCount } from "@/lib/utils";

import { cardFacts } from "../home/place-card";
import { placeFactLine, placeOpenFact } from "../home/place-facts";
import { SeenBeacon } from "../home/SeenBeacon";
import { PremierPill } from "../home/offer-button";
import { CardBonusStrip, SearchRowButtons } from "./SearchRowButtons";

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
// - Google's reviews, Instagram's and Facebook's followers in three equal
//   gray boxes, each centred (SocialNumbers; Pato, MESITA-7410). A number we
//   don't have is a dash beside a grey logo;
// - Reserve, black, 40px, the details' full width (SearchRowButtons `big`);
// - under the photo-and-details row, the bonus strip, the card's full width:
//   "+20% Buy Bonus" green and "+50% Bid Bonus" blue, only what the place
//   really offers, none when it offers neither (MESITA-7659, Pato 2026-12-22);
// - a Premier place wears a pink pill beside its name, never on the photo.
// About 190px tall, and from lg, where the column is 520px, 216px (Pato,
// MESITA-7439: "catalog wider and taller"). The whole card is
// one link (the name's, stretched over it) that selects the place and opens
// it; the buttons sit above it and never do. The selected place's card wears
// an ink ring.

/** The card: the photo-and-details row, then the bonus strip.
 *  SearchListPanel's loading card reads these too. */
export const CARD =
  "bg-card relative flex flex-col overflow-hidden rounded-(--ds-radius-xl) border border-[var(--tile-line,var(--ds-separator))]";
/** The photo-and-details row. */
export const CARD_ROW = "flex lg:min-h-[216px]";
/** The bonus strip: 8px in on every side (12 from lg), above the card's
 *  link. */
export const CARD_STRIP = "relative z-10 p-2 lg:p-3";
/** The photo, at the left: 132px wide (192px from lg), the card's height,
 *  to the card's edge (the card clips it to its corners). */
export const PHOTO =
  "w-[132px] shrink-0 self-stretch rounded-none lg:w-[192px]";
/** At the photo's right: the lines, the numbers, the buttons, in the
 *  card's padding (the photo has none). */
export const CARD_BODY =
  "flex min-w-0 flex-1 flex-col justify-between gap-2 p-3 lg:p-4";
/** Reserve, above the card's link. */
export const CARD_FOOT = "relative z-10";
/** The name and its two lines. */
export const CARD_LINES = "flex min-w-0 flex-col gap-px";

/** The three numbers' row, on the buttons' 8px gap. */
export const SOCIAL_ROW = "grid grid-cols-3 gap-2";
/** One number's box: 36px, light gray, the buttons' corners. */
export const SOCIAL_BOX = "h-9 min-w-0 rounded-(--ds-radius-sm)";

/** Google's reviews, Instagram's and Facebook's followers, a box each: the
 *  logo and the number, centred; the word is for screen readers. */
function SocialNumbers({ place }: { place: Place }) {
  const t = useT();
  const followers = (n: number | null | undefined) =>
    typeof n === "number" && n > 0 ? formatCompactCount(n) : null;
  const items = [
    {
      name: "Google",
      logo: <GoogleMapsMark />,
      value: cardFacts(place).reviews,
      word: t("home.card.reviews"),
    },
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
    <span className={cn(SOCIAL_ROW, "text-[13px] leading-5")} data-row-social>
      {items.map((item) => (
        <span
          key={item.name}
          className={cn(
            SOCIAL_BOX,
            "flex items-center justify-center gap-1 bg-[var(--tile-soft,var(--ds-fill))]",
          )}
        >
          <span
            className={cn(
              "shrink-0",
              item.value === null && "opacity-50 grayscale",
            )}
          >
            {item.logo}
          </span>
          <span className="sr-only">{item.name}</span>
          <span
            className={
              item.value === null
                ? "text-muted-foreground"
                : "text-foreground font-bold"
            }
          >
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
     <span className={CARD_ROW}>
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
        <SocialNumbers place={place} />
        <SearchRowButtons place={place} big className={CARD_FOOT} />
      </span>
     </span>
      <CardBonusStrip place={place} big className={CARD_STRIP} />
    </li>
  );
}
