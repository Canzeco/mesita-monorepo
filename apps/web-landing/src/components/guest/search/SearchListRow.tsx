"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FacebookLogo, GoogleLogo, InstagramLogo, SizedImage } from "@mesita/place-profile";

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
 *  distance left out, `kind · $ · ★ 4.7 (8.9K)`. The map already says
 *  where the place is. */
export function searchFactLine(place: Place): string | null {
  return placeFactLine({ ...place, distance_km: null });
}

// ONE PLACE IN DISCOVER'S PLACES COLUMN. MESITA-6789 (Pato 2026-12-12: "must
// contain more info, like google and instagram followers and facebook ...
// make design cleaner"): a white card, top to bottom —
// - the photos: up to three side by side (the first twice as wide), 180px;
// - the name, then two lines: `kind · area`, and Open or Closed with the
//   hour and the price per person. No distance (MESITA-6609) and no `$`:
//   the range says it;
// - the three channels with the place profile's own logos: Google's rating
//   and reviews, Instagram's and Facebook's followers (SocialNumbers). The
//   rating is said there only;
// - the pitch, else the description, two lines at most;
// - Reserve · Discounts +X%, 44px (SearchRowButtons `big`).
// All but the buttons is one link that selects the place and opens it; the
// buttons never do. The selected place's card wears an ink ring.
//
// ONE STEP, EVERY WAY (MESITA-6749, Pato 2026-12-11: "take care of the grid
// margins / vertical and horizontal must be the same with the buttons"):
// 12px around the card, between the photos, between the photos and the
// name, between the lines and the buttons, and between the two buttons. The
// photos sit inside that margin, each with its own 10px corners, instead of
// running to the card's edge.

/** The card's one spacing step: 12px (MESITA-6749). SearchListPanel's
 *  loading card reads it too. */
export const STEP_PAD = "p-3";
export const STEP_GAP = "gap-3";
/** A photo cell's corners inside the card's 16px ones (16 − 12 + 6). */
const PHOTO_CELL = "bg-muted relative block overflow-hidden rounded-[10px]";

/** Google · Instagram · Facebook: the logo, the number, its one word. A
 *  channel with no number draws nothing; none at all draws no row. */
function SocialNumbers({ place }: { place: Place }) {
  const t = useT();
  const { rating, reviews } = cardFacts(place);
  const followers = (n: number | null | undefined) =>
    typeof n === "number" && n > 0 ? formatCompactCount(n) : null;
  const instagram = followers(place.instagram_followers_count);
  const facebook = followers(place.facebook_followers);
  const reviewsWord = t("home.card.reviews");
  const followersWord = t("home.card.followers");
  const cells = [
    rating || reviews
      ? {
          name: "Google",
          logo: <GoogleLogo compact />,
          value: rating ? `${rating} ★` : reviews,
          word: rating ? (reviews ? `${reviews} ${reviewsWord}` : null) : reviewsWord,
        }
      : null,
    instagram ? { name: "Instagram", logo: <InstagramLogo compact />, value: instagram, word: followersWord } : null,
    facebook ? { name: "Facebook", logo: <FacebookLogo compact />, value: facebook, word: followersWord } : null,
  ].filter((cell) => cell !== null);
  if (cells.length === 0) return null;
  return (
    <span
      className={cn("@container flex items-center gap-2", cells.length === 3 ? "justify-between" : "gap-6")}
      data-row-social
    >
      {cells.map((cell) => (
        <span key={cell.name} className="flex min-w-0 items-center gap-1.5">
          {cell.logo}
          <span className="flex min-w-0 flex-col">
            <span className="sr-only">{cell.name}</span>
            <span className="text-foreground truncate text-sm leading-[18px] font-bold">{cell.value}</span>
            {cell.word ? (
              <span
                className={cn(
                  "text-muted-foreground truncate text-[11px] leading-[14px]",
                  // The narrowest column: the logo says "followers" alone.
                  cell.name !== "Google" && "hidden @min-[20rem]:block",
                )}
              >
                {cell.word}
              </span>
            ) : null}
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
  const first = cardPhoto(place);
  const photos = [first, ...(place.photos ?? []).filter((p) => p && p !== first)]
    .filter((p): p is string => Boolean(p))
    .slice(0, 3);
  const placeholder = placePlaceholder(place);
  const facts = cardFacts(place);
  const what = [facts.kind, place.zone].filter(Boolean).join(" · ");
  const open = placeOpenFact(place);
  const price = enrichPlaceOverview(place).price_range ?? facts.price;
  const about = place.pitch || place.description;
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
        "bg-card flex flex-col rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.08)] transition-shadow",
        STEP_PAD,
        STEP_GAP,
        selected && "ring-foreground ring-2",
      )}
    >
      <Anchor
        href={target}
        onClick={() => onSelect(place)}
        aria-current={selected ? "true" : undefined}
        className={cn("focus-visible:ring-primary flex flex-col rounded-[10px] outline-none focus-visible:ring-2", STEP_GAP)}
      >
        <span
          className={cn(
            "grid h-[180px]",
            STEP_GAP,
            photos.length === 3 ? "grid-cols-[2fr_1fr] grid-rows-2" : photos.length === 2 ? "grid-cols-[2fr_1fr]" : "grid-cols-1",
          )}
          aria-hidden
        >
          {photos.length > 0 ? (
            photos.map((src, i) => (
              <span key={src} className={cn(PHOTO_CELL, i === 0 && photos.length === 3 && "row-span-2")}>
                <SizedImage src={src} size="card" alt="" fill sizes={i === 0 ? "320px" : "160px"} className="object-cover object-center" />
              </span>
            ))
          ) : (
            <span
              className={cn(
                PHOTO_CELL,
                "text-muted-foreground flex items-center justify-center leading-none select-none",
                placeholder.kind === "emoji" ? "text-5xl" : "text-2xl font-bold tracking-tight",
              )}
            >
              {placeholder.kind === "emoji" ? placeholder.emoji : placeholder.text}
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-1 leading-snug">
          <span className="text-foreground line-clamp-1 text-[17px] font-bold">{place.name}</span>
          {what ? (
            <span className="text-muted-foreground line-clamp-1 text-[13px]" data-row-facts>
              {what}
            </span>
          ) : null}
          {open || price ? (
            <span className="text-muted-foreground line-clamp-1 text-[13px]" data-row-open>
              {open ? (
                <>
                  <span className={cn("font-semibold", open.open ? "text-fact-open" : "text-fact-closed")}>
                    {open.open ? "Open" : "Closed"}
                  </span>
                  {open.tail ? ` ${open.tail}` : null}
                </>
              ) : null}
              {open && price ? " · " : null}
              {price}
            </span>
          ) : null}
        </span>
        <SocialNumbers place={place} />
        {about ? (
          <span className="text-muted-foreground line-clamp-2 text-[13px] leading-snug" data-row-pitch>
            {about}
          </span>
        ) : null}
      </Anchor>
      <SearchRowButtons place={place} big />
    </li>
  );
}
