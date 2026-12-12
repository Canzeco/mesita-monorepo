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

// ONE PLACE IN DISCOVER'S PLACES COLUMN. MESITA-6792 (Pato 2026-12-12: "make
// a better design", then "build A", the "One photo" board of the Mesita place
// card canvas): a white card, top to bottom —
// - ONE photo, 144px, with nothing on it ("put time not on the image");
// - the name, then `kind · area · price` in grey. No distance (MESITA-6609)
//   and no Google stars (MESITA-6801, Pato 2026-12-12: "don't mention google
//   stars");
// - one line: Open or Closed and its hour, then Google's reviews, Instagram's
//   and Facebook's followers (SocialNumbers; they wrap under on a narrow card);
// - Reserve · Discounts +X%, 44px (SearchRowButtons `big`).
// SHORTER (MESITA-6801, Pato: "make this shorter design"): it was 480px tall.
// No description: it was the messiest part. All but the buttons is one link
// that selects the place and opens it; the buttons never do. The selected
// place's card wears an ink ring.
//
// 12px everywhere: around the card, between its blocks and between the two
// buttons (MESITA-6749).

/** The card's margin and the step between its blocks. SearchListPanel's
 *  loading card reads them too. */
export const STEP_PAD = "p-3";
export const STEP_GAP = "gap-3";

/** Google's reviews, Instagram's and Facebook's followers on one line: the
 *  logo and the number; the word is read aloud only. A channel with no number
 *  draws nothing. */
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
  ].filter((cell) => cell.value);
  if (cells.length === 0) return null;
  return (
    <span className="flex shrink-0 items-center gap-3" data-row-social>
      {cells.map((cell) => (
        <span key={cell.name} className="text-foreground flex items-center gap-1 text-sm leading-5 font-semibold">
          {cell.logo}
          <span className="sr-only">{cell.name}</span>
          {cell.value}
          <span className="sr-only">{cell.word}</span>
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
        <span className="bg-muted relative block h-[144px] overflow-hidden rounded-xl">
          {photo ? (
            <SizedImage src={photo} size="card" alt="" fill sizes="460px" className="object-cover object-center" />
          ) : (
            <span
              aria-hidden
              className={cn(
                "text-muted-foreground flex h-full items-center justify-center leading-none select-none",
                placeholder.kind === "emoji" ? "text-5xl" : "text-2xl font-bold tracking-tight",
              )}
            >
              {placeholder.kind === "emoji" ? placeholder.emoji : placeholder.text}
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-1 px-1">
          <span className="text-foreground line-clamp-2 text-[17px] leading-6 font-bold tracking-[-0.01em] @min-[20rem]:text-[19px]">
            {place.name}
          </span>
          {what || price ? (
            <span className="text-muted-foreground line-clamp-2 text-sm leading-5" data-row-facts>
              {what}
              {what && price ? " · " : null}
              {price ? <span className="whitespace-nowrap">{price}</span> : null}
            </span>
          ) : null}
          <span className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
            {open ? (
              <span className="text-muted-foreground max-w-full truncate text-sm leading-5" data-row-open>
                <span className={cn("font-semibold", open.open ? "text-fact-open" : "text-fact-closed")}>
                  {open.open ? "Open" : "Closed"}
                </span>
                {open.tail ? `${open.open ? " " : " · "}${toAmPm(open.tail)}` : null}
              </span>
            ) : null}
            <SocialNumbers place={place} />
          </span>
        </span>
      </Anchor>
      <SearchRowButtons place={place} big />
    </li>
  );
}
