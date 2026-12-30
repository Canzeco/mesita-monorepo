"use client";

// The city at the search bar's right end from md, and its quick search of every
// city and area. A phone's is SearchCities.tsx.

import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Check, ChevronDown, Map as MapIcon, MapPin, X } from "lucide-react";
import { type City, CONTINENTS, type Country, flagEmoji } from "@/lib/cities";
import { cn } from "@/lib/utils";
import type { SearchSuggestion } from "@/lib/api/search-suggest";
import { useT } from "@/i18n/useT";
import { locationLine } from "./location-line";
import { isPlainClick } from "./plain-click";

/** A CITY'S COLOURED ICON (MESITA-6711, Pato: "each city with colored icon"):
 *  a rounded square in its country's colour holding the country's flag. */
function CityIcon({ country, size = 40 }: { country: Country; size?: number }) {
  // A round flag (MESITA-6739): the flag emoji blown up and clipped to a
  // circle, the country colour behind it where a system has no flag emoji.
  // No mark on top (MESITA-6744, Pato: "remove the stupid building icons").
  return (
    <span
      aria-hidden
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-full"
      style={{ width: size, height: size, background: country.color }}
    >
      <span
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 leading-none select-none"
        style={{ fontSize: Math.round(size * 1.75) }}
      >
        {flagEmoji(country.id)}
      </span>
    </span>
  );
}

type LocationRow = Extract<SearchSuggestion, { kind: "location" }>;

/** Lower case, accents gone: "México" finds "mexico" (MESITA-7380). */
function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** THE CITY, FROM md (Pato, MESITA-8194: "at the right of searchbar, like a
 *  quick search"): a white pill in the bar. Pressed, a "City or area" field
 *  takes the bar's place and the list of every city covers the panel under
 *  Places | Social; what is typed also finds Google's areas. A pick moves the
 *  map there. On a phone, SearchCities.
 *  The list is always in the page, hidden while closed: each city is a real
 *  link a search engine follows to the city's page (MESITA-8167). */
export function CityMenu({
  label,
  activeId,
  order,
  hrefOf,
  onPick,
  query,
  onQuery,
  areas,
  busy,
  onArea,
  className,
}: {
  /** The city the page names, or "Cities" when the map is on none. */
  label: string;
  /** That city's row in the list, or null. */
  activeId: string | null;
  /** Cities with places first; null = the list's own order. Continents and
   *  countries keep theirs (Mexico first). */
  order: readonly string[] | null;
  /** A city's page. */
  hrefOf: (city: City) => string;
  onPick: (city: City) => void;
  /** The words in its field, and the areas Google finds for them. */
  query: string;
  onQuery: (next: string) => void;
  areas: readonly LocationRow[];
  /** Google is still looking. */
  busy: boolean;
  onArea: (area: LocationRow) => void;
  className?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const pill = useRef<HTMLButtonElement>(null);
  const inOrder = (country: Country) =>
    order
      ? [...country.cities].sort(
          (a, b) => order.indexOf(a.id) - order.indexOf(b.id),
        )
      : country.cities;
  // THE MENU, CLEANER (MESITA-7380, Pato: "fix menu cities selection … that
  // feels like shit"): a find field on top that filters by city or country,
  // continents as headings that stay pinned while their cities scroll under
  // them, the country on a second line under the city so nothing crowds, a
  // thin scrollbar, and the arrow keys and Enter work from the field.
  const q = fold(query.trim());
  const groups = CONTINENTS.map((continent) => ({
    continent,
    rows: continent.countries.flatMap((country) =>
      inOrder(country)
        .filter(
          (c) =>
            !q ||
            fold(c.name).includes(q) ||
            fold(t(country.labelKey)).includes(q),
        )
        .map((c) => ({ c, country })),
    ),
  })).filter((g) => g.rows.length > 0);
  const shown = groups.flatMap((g) => g.rows);
  // A listed city is not also an area.
  const named = new Set(shown.map(({ c }) => fold(c.name)));
  const more = q ? areas.filter((a) => !named.has(fold(a.mainText))) : [];
  const count = shown.length + more.length;
  const close = useCallback(() => {
    setOpen(false);
    onQuery("");
  }, [onQuery]);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) close();
    };
    window.addEventListener("pointerdown", down);
    // Opened on the city the map is in, the field ready to type.
    list.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: "center" });
    field.current?.focus({ preventScroll: true });
    return () => window.removeEventListener("pointerdown", down);
  }, [open, close]);
  // The highlighted row stays in view as the arrows move it.
  useEffect(() => {
    if (!open) return;
    list.current
      ?.querySelector(`[data-row="${cursor}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [cursor, open]);
  const pick = (c: City) => {
    onPick(c);
    close();
    pill.current?.focus({ preventScroll: true });
  };
  const pickArea = (area: LocationRow) => {
    onArea(area);
    close();
    pill.current?.focus({ preventScroll: true });
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      pill.current?.focus({ preventScroll: true });
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((i) => Math.max(0, Math.min(count - 1, i + 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const area = more[cursor - shown.length];
      if (shown[cursor]) pick(shown[cursor].c);
      else if (area) pickArea(area);
    }
  };
  return (
    <div ref={box} className={cn("min-w-0 shrink-0", className)}>
      <button
        ref={pill}
        type="button"
        onClick={() => {
          if (open) return close();
          setCursor(
            Math.max(
              0,
              shown.findIndex(({ c }) => c.id === activeId),
            ),
          );
          setOpen(true);
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t("guest.search.cities.pill", { city: label })}
        className="bg-ds-paper text-ds-ink shadow-ds-card focus-visible:ring-ds-ink flex h-11 max-w-[170px] cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[15px] leading-5 font-semibold outline-none focus-visible:ring-2 xl:max-w-[210px]"
        data-cities-menu-button
      >
        <MapPin
          aria-hidden
          className="hidden size-[17px] shrink-0 lg:block"
          strokeWidth={2.2}
        />
        <span className="truncate">{label}</span>
        <ChevronDown
          aria-hidden
          className="size-[15px] shrink-0"
          strokeWidth={2.5}
        />
      </button>
      <div
        className={cn(
          "bg-ds-paper absolute inset-x-0 top-[57px] bottom-0 z-40 flex-col",
          open ? "flex" : "hidden",
        )}
        data-cities-menu={open || undefined}
      >
        <div className="shrink-0 px-5 pt-4 pb-2">
          <label className="border-ds-ink flex h-[52px] items-center gap-2.5 rounded-full border-2 pr-1 pl-4">
            <MapPin
              className="text-ds-ink size-[18px] shrink-0"
              strokeWidth={2.2}
              aria-hidden
            />
            <input
              ref={field}
              value={query}
              onChange={(e) => {
                onQuery(e.target.value);
                setCursor(0);
              }}
              onKeyDown={keys}
              placeholder={t("guest.search.cities.find")}
              aria-label={t("guest.search.cities.find")}
              aria-controls="cities-menu-list"
              aria-activedescendant={
                shown[cursor]
                  ? `cities-menu-${shown[cursor].c.id}`
                  : more[cursor - shown.length]
                    ? `cities-menu-area-${cursor}`
                    : undefined
              }
              className="text-foreground placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-[15px] outline-none"
            />
            <button
              type="button"
              onClick={() => {
                close();
                pill.current?.focus({ preventScroll: true });
              }}
              aria-label={t("guest.search.cities.close")}
              className="text-ds-ink bg-ds-fill focus-visible:ring-ds-ink flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2"
            >
              <X aria-hidden className="size-4" strokeWidth={2.5} />
            </button>
          </label>
        </div>
        <div
          ref={list}
          id="cities-menu-list"
          role="listbox"
          aria-label={t("guest.search.cities.title")}
          className="min-h-0 flex-1 [scrollbar-width:thin] [scrollbar-color:var(--ds-border)_transparent] overflow-y-auto overscroll-contain px-2 pb-2"
        >
          {count === 0 ? (
            <p className="text-muted-foreground px-3 py-8 text-center text-[15px]">
              {t(busy ? "guest.search.searching" : "guest.search.cities.none")}
            </p>
          ) : null}
          {/* A heading per continent (MESITA-6746, Pato: "the modal must
                separate by continents"), pinned while its cities pass. */}
          {groups.map(({ continent, rows }) => (
            <div
              key={continent.id}
              role="group"
              aria-label={t(continent.labelKey)}
            >
              <p className="text-muted-foreground bg-ds-paper sticky top-0 z-10 px-3 pt-3 pb-2 text-[12px] font-bold tracking-[0.08em] uppercase">
                {t(continent.labelKey)}
              </p>
              {rows.map(({ c, country }) => {
                const at = shown.findIndex((r) => r.c.id === c.id);
                const on = activeId === c.id;
                const lit = cursor === at;
                return (
                  <a
                    key={c.id}
                    id={`cities-menu-${c.id}`}
                    href={hrefOf(c)}
                    role="option"
                    tabIndex={-1}
                    aria-selected={on}
                    aria-current={on ? "page" : undefined}
                    data-row={at}
                    onPointerMove={() => setCursor(at)}
                    onClick={(e) => {
                      if (!isPlainClick(e)) return;
                      e.preventDefault();
                      pick(c);
                    }}
                    className={cn(
                      "text-foreground rounded-ds-md flex w-full items-center gap-3 px-3 py-2 text-left transition-colors outline-none",
                      lit && "bg-soft",
                    )}
                  >
                    <CityIcon country={country} size={34} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span
                        className={cn(
                          "truncate text-[15px] leading-5",
                          on ? "font-bold" : "font-semibold",
                        )}
                      >
                        {c.name}
                      </span>
                      <span className="text-muted-foreground truncate text-[13px] leading-[18px]">
                        {t(country.labelKey)}
                      </span>
                    </span>
                    {on ? (
                      <span className="bg-ds-ink text-ds-on-dark flex size-6 shrink-0 items-center justify-center rounded-full">
                        <Check
                          className="h-3.5 w-3.5"
                          strokeWidth={3}
                          aria-hidden
                        />
                      </span>
                    ) : null}
                  </a>
                );
              })}
            </div>
          ))}
          {/* What Google finds beside the listed cities: a neighbourhood,
              another city, a state (MESITA-8194). */}
          {more.map((area, i) => {
            const at = shown.length + i;
            return (
              <button
                key={area.placeId}
                id={`cities-menu-area-${at}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={false}
                data-row={at}
                onPointerMove={() => setCursor(at)}
                onClick={() => pickArea(area)}
                className={cn(
                  "text-foreground rounded-ds-md flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left outline-none",
                  cursor === at && "bg-soft",
                )}
              >
                <span className="bg-ds-fill text-ds-muted flex size-[34px] shrink-0 items-center justify-center rounded-full">
                  <MapIcon aria-hidden className="size-4" strokeWidth={2.2} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[15px] leading-5 font-semibold">
                    {area.mainText}
                  </span>
                  <span className="text-muted-foreground truncate text-[13px] leading-[18px]">
                    {locationLine(t, area)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
