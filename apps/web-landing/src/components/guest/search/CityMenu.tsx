"use client";

// All cities, at the end of the line of cities from md, and its quick search of
// every city and area. The cities in sight are CityLine.tsx; a phone's, SearchCities.tsx.

import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Check, ChevronDown, Map as MapIcon, MapPin, X } from "lucide-react";
import { type City, CONTINENTS, type Country } from "@/lib/cities";
import { cn } from "@/lib/utils";
import type { SearchSuggestion } from "@/lib/api/search-suggest";
import { useT } from "@/i18n/useT";
import { CountryFlag } from "./CountryFlag";
import { locationLine } from "./location-line";
import { isPlainClick } from "./plain-click";

type LocationRow = Extract<SearchSuggestion, { kind: "location" }>;

/** Lower case, accents gone: "México" finds "mexico" (MESITA-7380). */
function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** ALL CITIES, FROM md (Pato, MESITA-8194: "like a quick search"; at the end of
 *  the line of cities since MESITA-8260). Pressed, a "City or area" field and
 *  every city open under the line, over the list and the map; what is typed
 *  also finds Google's areas. A pick moves the map there. `--cities` is the
 *  line's height (SearchClient.tsx). */
export function CityMenu({
  activeId,
  order,
  hrefOf,
  onPick,
  query,
  onQuery,
  areas,
  busy,
  onArea,
}: {
  /** The city the map is in, or null. */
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
  // Up and down go by what is drawn, columns and all: the nearest row over or
  // under the lit one, and in it the city closest to the same column.
  const step = (down: boolean) => {
    const rows = [
      ...(list.current?.querySelectorAll<HTMLElement>("[data-row]") ?? []),
    ].map((el) => ({
      at: Number(el.dataset.row),
      box: el.getBoundingClientRect(),
    }));
    const from = rows.find((r) => r.at === cursor)?.box;
    if (!from) return setCursor(0);
    const gap = (r: { box: DOMRect }) =>
      down ? r.box.top - from.top : from.top - r.box.top;
    const next = rows
      .filter((r) => gap(r) > 1)
      .sort(
        (a, b) =>
          gap(a) - gap(b) ||
          Math.abs(a.box.left - from.left) - Math.abs(b.box.left - from.left),
      )[0];
    if (next) setCursor(next.at);
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      pill.current?.focus({ preventScroll: true });
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      step(true);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      step(false);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const area = more[cursor - shown.length];
      if (shown[cursor]) pick(shown[cursor].c);
      else if (area) pickArea(area);
    }
  };
  return (
    <div ref={box} className="shrink-0">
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
        className="bg-ds-fill text-ds-ink hover:bg-ds-separator focus-visible:ring-ds-ink flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[15px] leading-5 font-semibold whitespace-nowrap transition-colors outline-none focus-visible:ring-2"
        data-cities-menu-button
      >
        {t("guest.search.cities.all")}
        <ChevronDown
          aria-hidden
          className={cn("size-4 shrink-0", open && "rotate-180")}
          strokeWidth={2.5}
        />
      </button>
      {open ? (
        <div
          className="bg-ds-paper shadow-ds-float absolute inset-x-0 top-(--cities) z-40 flex max-h-[calc(100%-var(--cities))] flex-col"
          data-cities-menu
        >
          <div className="shrink-0 px-5 pt-[18px] pb-2 lg:px-8">
            <label className="border-ds-ink flex h-[52px] max-w-[560px] items-center gap-2.5 rounded-full border-2 pr-1 pl-4">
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
            className="min-h-0 flex-1 [scrollbar-width:thin] [scrollbar-color:var(--ds-border)_transparent] overflow-y-auto overscroll-contain px-2 pb-4 lg:px-5"
          >
            {count === 0 ? (
              <p className="text-muted-foreground px-3 py-8 text-center text-[15px]">
                {t(
                  busy ? "guest.search.searching" : "guest.search.cities.none",
                )}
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
                <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))]">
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
                          lit && "bg-ds-fill",
                        )}
                      >
                        <CountryFlag
                          countryId={country.id}
                          color={country.color}
                          size={34}
                        />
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
                    cursor === at && "bg-ds-fill",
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
      ) : null}
    </div>
  );
}
