"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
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

// ONE PLACE IN DISCOVER'S PLACES COLUMN, LED BY ITS PHOTO (MESITA-7105, Pato
// 2026-12-15: "c", one big photo, on the place card canvas): every card has
// the same rows and the same height, whatever the place knows about itself:
// - the photo, 196px tall, edge to edge across the card, with nothing on it;
// - the name, `kind · area`, then Open or Closed with its hour and the price,
//   one line each, cut short rather than wrapped. A line with nothing to say
//   keeps its height. No distance (MESITA-6609), no Google stars (MESITA-6801);
// - Google's reviews, Instagram's and Facebook's followers on one light line
//   (SocialNumbers). A number we don't have is a dash beside a grey logo;
// - under a thin line, Reserve · Discounts +X%, 44px (SearchRowButtons `big`).
// All but the buttons is one link that selects the place and opens it; the
// buttons never do. The selected place's card wears an ink ring.

/** The card. SearchListPanel's loading card reads these too. */
export const CARD = "bg-card flex flex-col overflow-hidden rounded-[20px] border border-[#ebebeb]";
/** The photo, edge to edge. */
export const PHOTO_H = "h-[196px]";
/** Under the photo: 16px at the sides, 12px between the blocks. */
export const CARD_BODY = "flex flex-col gap-3 px-4 pt-3.5 pb-3.5";
/** The buttons, under a thin line across the card (MESITA-7112), 16px on every side. */
export const CARD_FOOT = "border-t border-[#ebebeb] p-4";
/** The name and its two lines. */
export const CARD_LINES = "flex min-w-0 flex-col gap-0.5";

/** Google's reviews, Instagram's and Facebook's followers on one line: the
 *  logo, the number, its word. A narrow column keeps the word for screen
 *  readers only, so the three always fit. */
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
    <span className="flex h-5 items-center justify-between gap-2 text-[13px] leading-5" data-row-social>
      {items.map((item) => (
        <span key={item.name} className="flex min-w-0 items-center gap-1.5">
          <span className={cn("shrink-0", item.value === null && "opacity-50 grayscale")}>{item.logo}</span>
          <span className="sr-only">{item.name}</span>
          <span className={item.value === null ? "text-muted-foreground" : "text-foreground font-bold"}>
            {item.value ?? "–"}
          </span>
          <span className="text-muted-foreground sr-only truncate @min-[27rem]:not-sr-only @min-[27rem]:truncate">
            {item.word}
          </span>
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
  const pathname = usePathname() ?? "";
  const target = placeHref(place.slug || place.id);
  const photo = cardPhoto(place);
  const placeholder = placePlaceholder(place);
  const facts = cardFacts(place);
  const price = enrichPlaceOverview(place).price_range?.replace(/ per person$/i, "") ?? facts.price;
  const what = [facts.kind, place.zone].filter(Boolean).join(" · ");
  const open = placeOpenFact(place);
  // FROM `/` A ROW IS A PLAIN LINK (MESITA-6437, as PhoneRowCard): `/` is
  // drawn outside the (guest) group, so a soft navigation would open the
  // place with an empty page behind it.
  const Anchor = pathname === "/discover" ? "a" : Link;
  return (
    <li
      data-row-card
      data-place-id={place.id}
      data-selected={selected || undefined}
      className={cn(CARD, "@container shrink-0", selected && "ring-foreground ring-2")}
    >
      <Anchor
        href={target}
        onClick={() => onSelect(place)}
        aria-current={selected ? "true" : undefined}
        className="focus-visible:ring-primary flex flex-col rounded-t-[19px] outline-none focus-visible:ring-2 focus-visible:ring-inset"
      >
        <span className={cn("bg-muted relative block overflow-hidden", PHOTO_H)}>
          {photo ? (
            <SizedImage src={photo} size="card" alt="" fill sizes="480px" className="object-cover object-[center_30%]" />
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
            <span className="text-foreground truncate text-lg leading-6 font-bold tracking-[-0.01em]">
              {place.name}
            </span>
            <span className="h-5 truncate" data-row-facts>
              {what}
            </span>
            <span className="h-5 truncate" data-row-open>
              {open ? (
                <>
                  <span className={cn("font-semibold", open.open ? "text-fact-open" : "text-fact-closed")}>
                    {open.open ? "Open" : "Closed"}
                  </span>
                  {open.tail ? `${open.open ? " " : " · "}${toAmPm(open.tail)}` : null}
                </>
              ) : null}
              {open && price ? " · " : null}
              {price}
            </span>
          </span>
          <SocialNumbers place={place} />
        </span>
      </Anchor>
      <SearchRowButtons place={place} big className={CARD_FOOT} />
    </li>
  );
}
