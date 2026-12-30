"use client";

// The city pill over the map from md and its menu of every city. A phone's is
// SearchCities.tsx.

import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, MapPin, Search } from "lucide-react";
import { type City, CONTINENTS, type Country, flagEmoji } from "@/lib/cities";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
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

/** Lower case, accents gone: "México" finds "mexico" (MESITA-7380). */
function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** THE CITY PILL, FROM md (MESITA-8176; the line of city pills of
 *  MESITA-6739 before): the city's name over the map's top; it drops the list
 *  of every city. A pick flies the map there. On a phone, SearchCities.
 *  The list is always in the page, hidden while closed: each city is a real
 *  link a search engine follows to the city's page (MESITA-8167). */
export function CityMenu({
  label,
  activeId,
  order,
  hrefOf,
  onPick,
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
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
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
  const close = () => {
    setOpen(false);
    setQuery("");
  };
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
  }, [open]);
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
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      pill.current?.focus({ preventScroll: true });
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((i) => Math.min(shown.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" && shown[cursor]) {
      e.preventDefault();
      pick(shown[cursor].c);
    }
  };
  return (
    <div ref={box} className="pointer-events-auto relative shrink-0">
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
        className="bg-ds-paper text-ds-ink shadow-ds-float hover:bg-ds-fill focus-visible:ring-ds-ink flex h-11 max-w-[14rem] cursor-pointer items-center gap-2 rounded-full px-4 text-[15px] leading-5 font-semibold outline-none focus-visible:ring-2"
        data-cities-menu-button
      >
        <MapPin aria-hidden className="size-4 shrink-0" strokeWidth={2.2} />
        <span className="truncate">{label}</span>
        <ChevronDown
          aria-hidden
          className={cn(
            "size-4 shrink-0 transition-transform motion-reduce:transition-none",
            open && "rotate-180",
          )}
          strokeWidth={2.4}
        />
      </button>
      <div
        className={cn(
          "rounded-ds-xl bg-ds-paper shadow-ds-float absolute top-full left-0 z-40 mt-2 max-h-[min(520px,65vh)] w-[360px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden",
          open ? "flex" : "hidden",
        )}
        data-cities-menu={open || undefined}
      >
        <div className="shrink-0 border-b border-black/[0.06] p-2">
          <label className="bg-soft rounded-ds-md flex h-11 items-center gap-3 px-4">
            <Search
              className="text-muted-foreground h-4 w-4 shrink-0"
              strokeWidth={2.4}
              aria-hidden
            />
            <input
              ref={field}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setCursor(0);
              }}
              onKeyDown={keys}
              placeholder={t("guest.search.cities.find")}
              aria-label={t("guest.search.cities.find")}
              aria-controls="cities-menu-list"
              aria-activedescendant={
                shown[cursor] ? `cities-menu-${shown[cursor].c.id}` : undefined
              }
              className="text-foreground placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-[15px] font-medium outline-none"
            />
          </label>
        </div>
        <div
          ref={list}
          id="cities-menu-list"
          role="listbox"
          aria-label={t("guest.search.cities.title")}
          className="min-h-0 flex-1 [scrollbar-width:thin] [scrollbar-color:var(--ds-border)_transparent] overflow-y-auto overscroll-contain px-2 pb-2"
        >
          {groups.length === 0 ? (
            <p className="text-muted-foreground px-3 py-8 text-center text-[15px]">
              {t("guest.search.cities.none")}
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
        </div>
      </div>
    </div>
  );
}
