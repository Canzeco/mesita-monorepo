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

// ONE PLACE IN DISCOVER'S PLACES COLUMN, ON A GRID (MESITA-6804, Pato
// 2026-12-12: "make each item a more grid standardized design", then "build"
// on card D of the Mesita place card canvas): every card has the same rows and
// the same height, whatever the place knows about itself —
// - three equal columns: the photo in the first, 100px tall, with nothing on
//   it ("put time not on the image"); across the other two the name, the kind,
//   `area · price`, then Open or Closed and its hour, one line each, cut short
//   rather than wrapped. No distance (MESITA-6609), no Google stars
//   (MESITA-6801), no description;
// - the same three columns again, boxed: Google's reviews, Instagram's and
//   Facebook's followers (SocialNumbers). A number we don't have is a dash, so
//   the boxes never move;
// - Reserve · Discounts +X%, 44px (SearchRowButtons `big`).
// All but the buttons is one link that selects the place and opens it; the
// buttons never do. The selected place's card wears an ink ring.
//
// 12px everywhere: around the card, between its blocks, its columns and the
// two buttons (MESITA-6749).

/** The card's margin and the step between its blocks. SearchListPanel's
 *  loading card reads them too. */
export const STEP_PAD = "p-3";
export const STEP_GAP = "gap-3";
/** The three columns the photo, the facts and the numbers share. */
export const ROW_GRID = "grid grid-cols-3 items-center gap-x-3";
/** The photo, and so the facts beside it. */
export const PHOTO_H = "h-[100px]";
/** The box of numbers: three equal cells, 60px with its border. */
export const NUMBERS_H = "h-[60px]";

/** Google's reviews, Instagram's and Facebook's followers: three equal cells,
 *  the logo and the number over its word. */
function SocialNumbers({ place }: { place: Place }) {
  const t = useT();
  const followers = (n: number | null | undefined) =>
    typeof n === "number" && n > 0 ? formatCompactCount(n) : null;
  const cells = [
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
    <span className={cn("grid grid-cols-3 rounded-xl border border-[#ebebeb]", NUMBERS_H)} data-row-social>
      {cells.map((cell) => (
        <span
          key={cell.name}
          className="flex min-w-0 flex-col items-center justify-center gap-0.5 border-l border-[#ebebeb] first:border-l-0"
        >
          <span className="text-foreground flex items-center gap-1.5 text-[15px] leading-5 font-bold">
            {cell.logo}
            <span className="sr-only">{cell.name}</span>
            {cell.value ?? <span className="text-muted-foreground font-normal">–</span>}
          </span>
          <span className="text-muted-foreground max-w-full truncate text-xs leading-4">{cell.word}</span>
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
  const where = [place.zone, price].filter(Boolean).join(" · ");
  const open = placeOpenFact(place);
  // FROM `/` A ROW IS A PLAIN LINK (MESITA-6437, as PhoneRowCard): `/` is
  // drawn outside the (guest) group, so a soft navigation would open the
  // place with an empty page behind it.
  const Anchor = pathname === "/" ? "a" : Link;
  return (
    <li
      data-row-card
      data-place-id={place.id}
      data-selected={selected || undefined}
      className={cn(
        "bg-card @container flex flex-col rounded-[20px] border border-[#ebebeb]",
        STEP_PAD,
        STEP_GAP,
        selected && "ring-foreground ring-2",
      )}
    >
      <Anchor
        href={target}
        onClick={() => onSelect(place)}
        aria-current={selected ? "true" : undefined}
        className={cn("focus-visible:ring-primary flex flex-col rounded-xl outline-none focus-visible:ring-2", STEP_GAP)}
      >
        <span className={ROW_GRID}>
          <span className={cn("bg-muted relative block overflow-hidden rounded-xl", PHOTO_H)}>
            {photo ? (
              <SizedImage src={photo} size="card" alt="" fill sizes="160px" className="object-cover object-center" />
            ) : (
              <span
                aria-hidden
                className={cn(
                  "text-muted-foreground flex h-full items-center justify-center leading-none select-none",
                  placeholder.kind === "emoji" ? "text-4xl" : "text-2xl font-bold tracking-tight",
                )}
              >
                {placeholder.kind === "emoji" ? placeholder.emoji : placeholder.text}
              </span>
            )}
          </span>
          <span className="text-muted-foreground col-span-2 flex min-w-0 flex-col gap-1 text-[13px] leading-5 @min-[20rem]:text-sm">
            <span className="text-foreground truncate text-base leading-6 font-bold tracking-[-0.01em] @min-[20rem]:text-lg">
              {place.name}
            </span>
            {facts.kind ? <span className="truncate">{facts.kind}</span> : null}
            {where ? (
              <span className="truncate" data-row-facts>
                {where}
              </span>
            ) : null}
            {open ? (
              <span className="truncate" data-row-open>
                <span className={cn("font-semibold", open.open ? "text-fact-open" : "text-fact-closed")}>
                  {open.open ? "Open" : "Closed"}
                </span>
                {open.tail ? `${open.open ? " " : " · "}${toAmPm(open.tail)}` : null}
              </span>
            ) : null}
          </span>
        </span>
        <SocialNumbers place={place} />
      </Anchor>
      <SearchRowButtons place={place} big />
    </li>
  );
}
