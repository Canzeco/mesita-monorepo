"use client";

import type { ReactNode } from "react";
import { setActiveLocation, useActiveLocation } from "@/lib/active-location";
import { CONTINENTS } from "@/lib/cities";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import type { HomeLens, Lens } from "./CatalogRails";
import { WIDE_HEADER_BAND, WIDE_HEADER_COLUMN } from "./place-grid-classes";
import { CITY_ICONS } from "../search/SearchCities";

// HOME'S WIDE HEADER (MESITA-6681, Pato 2026-12-11: "here in home don't put
// location like that … also remove social. simply do this: cities (list the
// cities with the icons), categories, restaurants. thats it."), from md
// only; the phone keeps its own bands. A full-width plum band
// (WIDE_HEADER_BAND) in the cards' column, scrolling with them:
//
//   (⛰)(🏛)(⛪)(🌊) …   every city, one scrolling row of circles in its
//   Monterrey CDMX …     country's colour; the chosen one ringed white
//   (📋)(🏪)(🍽️)(☕) …  Menu, All and the families (the caller's)
//
// No search field (Search is in the side menu) and no Nearby · Popular ·
// Social: Home ranks by Nearby.

const CITY =
  "flex w-[76px] shrink-0 flex-col items-center gap-2 rounded-xl outline-none transition focus-visible:ring-2 focus-visible:ring-white active:scale-[0.97]";

function CityRow() {
  const t = useT();
  const active = useActiveLocation();
  const cityId =
    active?.kind === "city"
      ? active.key.slice("city:".length)
      : active?.kind === "distrito"
        ? "monterrey"
        : null;
  const cities = CONTINENTS.flatMap((k) =>
    k.countries.flatMap((n) => n.cities.map((c) => ({ city: c, color: n.color }))),
  );
  return (
    <nav
      aria-label={t("guest.search.cities.title")}
      className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      data-home-cities
    >
      {cities.map(({ city, color }) => {
        const on = city.id === cityId;
        const Icon = CITY_ICONS[city.icon];
        return (
          <button
            key={city.id}
            type="button"
            aria-pressed={on}
            onClick={() => setActiveLocation({ kind: "city", id: city.id })}
            className={CITY}
          >
            <span
              aria-hidden
              className={cn(
                "flex h-15 w-15 items-center justify-center rounded-full transition",
                on ? "ring-[3px] ring-white" : "opacity-90 hover:opacity-100",
              )}
              style={{ background: color }}
            >
              <Icon className="h-7 w-7 text-white" strokeWidth={1.7} />
            </span>
            <span
              className={cn(
                "w-full truncate text-center text-[13px]",
                on ? "font-bold text-white" : "font-semibold text-white/85",
              )}
            >
              {city.name}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

export function WideHomeHeader({
  children,
}: {
  lens?: HomeLens;
  onSelect?: (key: Lens) => void;
  /** The family circles. */
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <div className={WIDE_HEADER_BAND} data-home-wide-header>
      <div className={WIDE_HEADER_COLUMN}>
        <h1 className="sr-only">{t("home.title")}</h1>
        <CityRow />
        {children}
      </div>
    </div>
  );
}
