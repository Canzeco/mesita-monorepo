"use client";

// THE CITIES IN SIGHT, FROM md (Pato, MESITA-8197: "i also want to see the
// list of cities to go to fast", "use flags"): one line that slides sideways,
// a flag and a name each, those with places first. A press moves the map there.
// Every city is a real link to its page, in the HTML the server sends, which
// is how a search engine finds it (MESITA-8167).

import { useEffect, useRef } from "react";

import { CONTINENTS, type City, type Country } from "@/lib/cities";
import { DEFAULT_CITY_ID } from "@/lib/guide-address";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

import { CountryFlag } from "./CountryFlag";
import { isPlainClick } from "./plain-click";
import { keepInSight, slideWithWheel } from "./slide-row";

const ALL: { city: City; country: Country }[] = CONTINENTS.flatMap((c) =>
  c.countries.flatMap((country) =>
    country.cities.map((city) => ({ city, country })),
  ),
);

/** Cities with places first; without the counts, Monterrey, where the places
 *  are, then the list's own order. */
function lineOf(order: readonly string[] | null) {
  const at = (id: string) =>
    order ? order.indexOf(id) : id === DEFAULT_CITY_ID ? -1 : 0;
  return [...ALL].sort((a, b) => at(a.city.id) - at(b.city.id));
}

export function CityLine({
  activeId,
  order,
  hrefOf,
  onPick,
}: {
  /** The city the map is in, or null. */
  activeId: string | null;
  order: readonly string[] | null;
  hrefOf: (city: City) => string;
  onPick: (city: City) => void;
}) {
  const t = useT();
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    keepInSight(line.current, "[aria-current='page']");
  }, [activeId]);
  return (
    <nav
      aria-label={t("guest.search.cities.title")}
      className="border-ds-separator hidden shrink-0 border-b md:[@media(min-height:500px)]:block"
      data-city-line
    >
      <div
        ref={line}
        onWheel={slideWithWheel}
        className="scrollbar-hide relative flex gap-6 overflow-x-auto overscroll-x-contain [mask-image:linear-gradient(to_right,#000_calc(100%-56px),transparent)] pt-2 pr-14 pl-5 lg:pl-8"
      >
        {lineOf(order).map(({ city, country }) => {
          const on = city.id === activeId;
          return (
            <a
              key={city.id}
              href={hrefOf(city)}
              aria-current={on ? "page" : undefined}
              onClick={(e) => {
                if (!isPlainClick(e)) return;
                e.preventDefault();
                onPick(city);
              }}
              className={cn(
                "focus-visible:ring-ds-ink flex h-12 shrink-0 items-center gap-2 border-b-3 pt-[3px] text-[16px] leading-[22px] font-semibold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-inset",
                on
                  ? "border-ds-ink text-ds-ink"
                  : "text-ds-muted hover:text-ds-ink border-transparent",
              )}
            >
              <CountryFlag
                countryId={country.id}
                color={country.color}
                size={24}
              />
              {city.name}
            </a>
          );
        })}
      </div>
    </nav>
  );
}
