"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SizedImage, type OfferInput } from "@mesita/place-profile";

import type { Place } from "@/lib/api/places";
import { cardPhoto, isGoogleOnlyPlace, placePlaceholder } from "@/lib/place-placeholder";
import { placeHref } from "@/lib/place-route";
import { cn } from "@/lib/utils";

import { listCardReservable, PlaceBannerRow } from "../home/offer-button";
import { PlaceFactsLines } from "../home/place-facts";

// ONE PLACE IN THE WIDE LIST (MESITA-6506; the canvas "Mesita web app"):
// a quiet row, the whole of it a link to the place. A 104px photo with
// rounded corners, the name, then the card's three fact lines, the last one
// (Open or Closed) in semibold. Each row is its own box with a hairline
// border (MESITA-6515, Pato: "put places inside a box with borders"). Its
// foot is the app card's Reserve | Buy Credits row (MESITA-6516, Pato: "the
// boxes must have reserve button and prepay button just as the app"): both
// open /app, each only when the place has it. The link and the buttons are
// siblings, never nested. The open place's box is tinted, its border ink.
export function SearchListRow({ place }: { place: Place }) {
  const pathname = usePathname() ?? "";
  const target = placeHref(place.slug || place.id);
  const byId = placeHref(place.id);
  const selected =
    pathname === target ||
    pathname.startsWith(`${target}/`) ||
    pathname === byId ||
    pathname.startsWith(`${byId}/`);
  const photo = cardPhoto(place);
  const placeholder = placePlaceholder(place);
  // FROM `/` A ROW IS A PLAIN LINK (MESITA-6437, as PhoneRowCard): `/` is
  // drawn outside the (guest) group, so a soft navigation would open the
  // place with an empty page behind it.
  const Anchor = pathname === "/" ? "a" : Link;
  const google = isGoogleOnlyPlace(place);
  const reservable = !google && listCardReservable(place);
  const offers =
    google || !place.offers
      ? null
      : ({ ...place.offers, vouchers_on_sale: place.vouchers_on_sale } as OfferInput);
  return (
    <li
      className={cn(
        "border-border bg-card hover:border-foreground/40 flex flex-col gap-2.5 rounded-[20px] border p-2.5 transition",
        selected && "border-foreground bg-muted",
      )}
      data-row-card
      data-selected={selected || undefined}
    >
      <Anchor
        href={target}
        aria-current={selected ? "true" : undefined}
        className="focus-visible:ring-primary flex items-stretch gap-3.5 rounded-[14px] outline-none focus-visible:ring-2"
      >
        <span className="bg-muted relative block h-[104px] w-[104px] shrink-0 overflow-hidden rounded-[14px]">
          {photo ? (
            <SizedImage
              src={photo}
              size="card"
              alt=""
              fill
              sizes="104px"
              className="object-cover object-center"
            />
          ) : (
            <span
              aria-hidden
              className={cn(
                "text-muted-foreground absolute inset-0 flex items-center justify-center leading-none select-none",
                placeholder.kind === "emoji"
                  ? "text-3xl"
                  : "text-xl font-bold tracking-tight",
              )}
            >
              {placeholder.kind === "emoji" ? placeholder.emoji : placeholder.text}
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 py-1 [&_[data-row-facts]]:text-muted-foreground [&_[data-row-open]]:text-foreground [&_[data-row-open]]:mt-auto [&_[data-row-open]]:font-semibold [&_[data-row-facts]]:flex-1">
          <span className="text-foreground truncate text-[17px] leading-snug font-bold">
            {place.name}
          </span>
          <PlaceFactsLines place={place} />
        </span>
      </Anchor>
      <PlaceBannerRow
        name={place.name}
        offers={offers}
        reservable={reservable}
        className="gap-2 [&>*]:h-10 [&>*]:text-sm"
      />
    </li>
  );
}
