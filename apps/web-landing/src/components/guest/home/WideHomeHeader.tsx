"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { useActiveLocation } from "@/lib/active-location";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import {
  ALL_CHIP,
  homeLensPath,
  type HomeLens,
  type Lens,
  NEAR_CHIP,
  SOCIAL_LENS,
} from "./CatalogRails";
import { LocationPicker } from "./LocationPicker";
import { WIDE_HEADER_BAND, WIDE_HEADER_COLUMN } from "./place-grid-classes";

// HOME'S WIDE HEADER (MESITA-6611, Pato 2026-12-10: "agrega emojis…
// utiliza más el espacio… o que se repita la search bar"), from md only;
// the phone keeps its own bands (HomeTopBar, the family circles). It sits
// in the list's scroller, in the cards' column (WIDE_COLUMN), so every block
// shares one left and right edge and scrolls with the cards:
//
//   ( ⌕ Search places in Monterrey        ) (📍 Nearby)(⭐ Popular)(😊 Social)
//   (📋)(🏪)(🍽️)(☕)(🍻) …                    the families, a full-width grid
//   Menu All  Restaurants Coffee Bar …
//
// The block is a full-width plum band (MESITA-6655, WIDE_HEADER_BAND): the
// field is white at 12% with white words, the chosen pill white with plum
// words, the others a white hairline.
// Row 1: a 60px field (Search's look, MESITA-6571: the glass, the
// "Search places in <city>" words) beside three 60px pills sharing the rest,
// the chosen one ink. Typing goes to /search (`?q=` carries the words). Row
// 2 is the caller's (CatalogRails' family circles; Social draws none).

/** The three section pills: the lens, its emoji, its words' key. A function,
 *  read when the header draws and never when this file loads: CatalogRails
 *  imports this file and this file imports the lens names back from it, so
 *  at load they do not exist yet and reading them crashed Home in the
 *  browser ("Cannot access … before initialization", MESITA-6631). */
const sections = (): readonly {
  key: HomeLens;
  emoji: string;
  label: string;
}[] => [
  { key: NEAR_CHIP, emoji: "📍", label: "home.lens.nearby" },
  { key: ALL_CHIP, emoji: "⭐", label: "home.lens.popular" },
  { key: SOCIAL_LENS, emoji: "😊", label: "home.lens.social" },
];

const SECTION =
  "flex h-15 min-w-0 items-center justify-center gap-2 rounded-full px-3 text-[17px] font-bold whitespace-nowrap transition outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--brand-pink-950)] active:scale-[0.98]";
const SECTION_ON = "bg-white text-[var(--brand-pink-950)]";
const SECTION_OFF = "border border-white/45 text-white hover:border-white";

/** The city a visitor with no pick looks from (LocationPicker's). */
const DEFAULT_CITY = "Monterrey";

/** The 60px search field: typing opens /search with the words. */
function WideSearchField() {
  const t = useT();
  const router = useRouter();
  const active = useActiveLocation();
  const city = active?.kind === "city" ? active.name : DEFAULT_CITY;
  const go = (text: string) => {
    const q = text.trim();
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  };
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        go(new FormData(e.currentTarget).get("q")?.toString() ?? "");
      }}
      className="flex h-15 min-w-0 flex-1 items-center gap-3 rounded-full bg-white/[0.12] px-[22px] text-white/85 focus-within:ring-2 focus-within:ring-white"
      data-home-search
    >
      <Search
        className="h-[22px] w-[22px] shrink-0"
        strokeWidth={2}
        aria-hidden
      />
      <input
        name="q"
        type="search"
        autoComplete="off"
        aria-label={t("home.searchLabel")}
        placeholder={t("guest.search.placeholderIn", { city })}
        onChange={(e) => {
          if (e.target.value.trim()) go(e.target.value);
        }}
        className="min-w-0 flex-1 bg-transparent text-[17px] text-white outline-none placeholder:text-white/85"
      />
    </form>
  );
}

export function WideHomeHeader({
  lens,
  onSelect,
  children,
}: {
  lens: HomeLens;
  /** Nearby and Popular swap in place on the places screen; without it every
   *  pill is a link to its lens's address. */
  onSelect?: (key: Lens) => void;
  /** Row 2: the family circles. */
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <div className={WIDE_HEADER_BAND} data-home-wide-header>
     <div className={WIDE_HEADER_COLUMN}>
      <h1 className="sr-only">{t("home.title")}</h1>
      {/* THREE ROWS (MESITA-6670, Pato: "searchbar and country must be on
          top. menu / searchbar and country / sections / families / body"):
          the search field and the city, then the three lenses, then the
          families (children). */}
      <div className="flex items-stretch gap-4">
        <WideSearchField />
        <div className="guest-web flex min-w-0 shrink-0">
          <LocationPicker band />
        </div>
      </div>
        <nav
          aria-label={t("home.lens.label")}
          className="mt-4 grid min-w-0 grid-cols-3 gap-2.5"
          data-home-sections
        >
          {sections().map((s) => {
            const on = lens === s.key;
            const className = cn(SECTION, on ? SECTION_ON : SECTION_OFF);
            const inner = (
              <>
                <span aria-hidden>{s.emoji}</span>
                <span className="truncate">{t(s.label)}</span>
              </>
            );
            const key = s.key;
            if (onSelect && key !== SOCIAL_LENS)
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSelect(key)}
                  aria-pressed={on}
                  className={className}
                >
                  {inner}
                </button>
              );
            return (
              <Link
                key={key}
                href={homeLensPath(key)}
                aria-current={on ? "page" : undefined}
                className={className}
              >
                {inner}
              </Link>
            );
          })}
        </nav>
      {children}
     </div>
    </div>
  );
}
