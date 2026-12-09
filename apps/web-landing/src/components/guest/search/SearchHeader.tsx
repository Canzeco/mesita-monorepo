"use client";

// Search's header (imported from the old guest web's SearchHeader.tsx,
// f89818baa^; MESITA-6438). ASK AI IS THE APP'S on the web (MESITA-6431): the
// bar's right end stays, wears the small phone mark and opens /app; the old
// popup is gone. Pato, MESITA-2409 — OpenTable's shape. MESITA-2879 puts
// back the MESITA-2875 chip row and the three-control bar row ("Location |
// Searchbar | Ask AI / Families Carousel as in the past"):
//
//   [ ⌖ │ ⚲ Search places…   │ ✨ AI ]      one 48px bar
//   [▦ Menu] [All] (○ Coffee) …             32px chips, floating
//
// AI IS THE BAR'S RIGHT END (Pato, 2026-11-23, MESITA-4799: "put the askai
// button joined to the searchbar"; a separate pill since MESITA-3009). LOCATE
// IS THE BAR'S LEFT END (MESITA-4814: "joined with no spaces"). Row one is one pill holding the query and AI, which opens a popup
// over Search (MESITA-4480). One token set: header-classes.ts. NO ADD
// DISC (MESITA-2876's `+`), and no Add button since MESITA-2883: Add a
// place has its own sheet (MESITA-2902). Under the bar's row one chip row:
// THE MENU AT THE FAR LEFT (Pato, MESITA-2882: "keep the Filters icon at the
// super left"), pinned outside the scroll: a white pill with the grid mark and
// the word (MESITA-4829; MESITA-4466 named it Menu), then All (MESITA-5199),
// then every family, each with its emoji (Pato, MESITA-3760: "the emojis must
// exist here too"; Home's column has worn them since MESITA-3683).
// THE MENU OPENS THE FAMILIES SHEET (Pato, MESITA-2903). ONE FAMILY (Pato,
// MESITA-4469: "not multiselector"): the Menu opens Home's Categories modal
// and a tap picks that one family, or All, and closes. A chip does the same.
// All is lit when none is; tapping the only lit family goes back to All. Sent
// as the server-side `familyKeys`. The Minimum Popularity stays the
// operator's, Admin › Discovery › Area.
//
// NO BAND (Pato, 2026-11-23, MESITA-4799: "make the searchbar background
// transparent"; MESITA-3019's white band is gone): both rows float on the
// map, let taps through between controls, and every control is a white pill
// with a shadow (header-classes.ts).
// The chips are shorter than the bar (MESITA-2996; reverses MESITA-2445).
// `children` (the bar's results, the load error) COVER the chip row and run
// on over the map (MESITA-2417); while the bar queries the chip row is not
// drawn at all (MESITA-2487).

import { Children, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { LayoutGrid, Smartphone, Sparkles } from "lucide-react";
import { APP_PAGE } from "@/lib/anonymous";
import { useT } from "@/i18n/useT";
import { FILTERABLE_PLACE_FAMILIES } from "@/lib/place-families";
import {
  clearMapFamilies,
  selectMapFamily,
  setMapFamilies,
  useMapFilters,
} from "@/lib/use-map-filters";
import { FamilyFilterSheet } from "./FamilyFilterSheet";
import { FamilyMark } from "@/lib/family-icons";
import { EVERY_CHIP } from "@/components/guest/home/CatalogRails";
import { EVERY_LABEL } from "./FamilyFilterSheet";
import { cn } from "@/lib/utils";
import { Wordmark } from "../BrandHeader";
import { routeHref } from "../routes";
import {
  BAR_ACTION,
  CHIP,
  CHIP_FILTERED,
  CHIP_OFF,
  CHIP_ON,
  HEADER_ICON,
  HEADER_ICON_STROKE,
  SEARCH_BAR,
} from "./header-classes";

// A chip's mark is its family's Fluent Flat picture, the same one Home's
// strip wears (MESITA-4782; the phone's emoji since MESITA-3760).
// From md the chips are plain words (MESITA-6506, the canvas).
const CHIP_MARK = "shrink-0 md:hidden";


export function SearchHeader({
  locate,
  bar,
  chipsHidden = false,
  children,
}: {
  /** Locate, the bar's left end. */
  locate: ReactNode;
  /** The query field; the bar takes what locate and AI leave. */
  bar: ReactNode;
  /** While the bar is querying the chip row is not drawn (MESITA-2487);
   *  the results then hang just under the bar's row. */
  chipsHidden?: boolean;
  /** Over the chips: the bar's results, the load error. */
  children?: ReactNode;
}) {
  const t = useT();
  const filters = useMapFilters();
  const everyFamily = filters.familyKeys.length === 0;
  // THE PICKED CHIP SLIDES TO THE MIDDLE (Pato, 2026-11-30, MESITA-5321: "if
  // I select a category, automatically scroll … and center that category …
  // to show the user that there are many"): from a tap or from the Menu
  // sheet. All, at the start, stays where it is.
  const chipsRef = useRef<HTMLElement | null>(null);
  const litKey = filters.familyKeys.join(",");
  useEffect(() => {
    const strip = chipsRef.current;
    const lit = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !lit) return;
    const box = strip.getBoundingClientRect();
    const at = lit.getBoundingClientRect();
    strip.scrollBy({ left: at.left - box.left - (box.width - at.width) / 2, behavior: "smooth" });
  }, [litKey]);
  const filtered = filters.familyKeys.length > 0;
  // `children` can be a list of `false`s while nothing is querying: draw the
  // wrapper only when something renders, or its strip eats the map's touches.
  const hasOver = Children.toArray(children).length > 0;
  const [sheetOpen, setSheetOpen] = useState(false);
  return (
    // pointer-events-none on the overlay, back on for each control: the gaps
    // between the pills are the map's.
    <div
      // From md the header docks at the top of the left column, over the
      // list (MESITA-6485); on a phone it floats over the map.
      className="md:bg-card pointer-events-none absolute inset-x-0 top-0 z-30 md:pointer-events-auto md:relative md:z-auto md:shrink-0 md:pb-1"
      data-search-header
    >
      {/* FROM md THE PANEL CARRIES THE MARK (MESITA-6506): the wordmark and
          Get the app, where the top band was. */}
      <div className="hidden items-center justify-between gap-3 px-5 pt-5 pb-3.5 md:flex">
        <Wordmark />
        <Link
          href={routeHref("app")}
          className="bg-foreground text-background focus-visible:ring-primary inline-flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-semibold transition outline-none hover:opacity-90 focus-visible:ring-2 active:scale-[0.98]"
          data-get-app
        >
          {t("guest.getApp.button")}
        </Link>
      </div>
      {/* Row one: the bar, locate joined at its left end and
          AI at its right (MESITA-4814). No bottom padding: the chip row's pt-1 + py-2 is the
          12px under it (MESITA-3012). */}
      <div className="flex min-w-0 items-center px-3 pt-3 md:px-5 md:pt-0 [&>*]:pointer-events-auto">
        <div className={cn(SEARCH_BAR, "flex-1")}>
          {locate}
          <div className="flex min-w-0 flex-1 pr-1 pl-3">{bar}</div>
          {/* The sparkle and the short word "AI" (Pato, MESITA-4496), the
              phone mark after it: Ask AI is the app's (MESITA-6431). */}
          <Link
            href={APP_PAGE}
            className={BAR_ACTION}
            data-search-ask-ai
            aria-label={t("guest.search.askAiInApp")}
          >
            <Sparkles className={HEADER_ICON} strokeWidth={HEADER_ICON_STROKE} aria-hidden />
            <span>AI</span>
            <Smartphone className="h-3 w-3 shrink-0 opacity-70" strokeWidth={2.25} aria-hidden />
          </Link>
        </div>
      </div>
      <div className="relative" data-search-chip-band>
        {/* py-2 inside the scroller, not around it: its overflow would clip
            the chips' shadows. 12px above the bar, below it (pt-1 + py-2) and
            at the sides (MESITA-3012); every gap on this row is 8px. */}
        <div
          className={cn(
            "flex min-w-0 items-center gap-2 pt-1 pl-3 md:pl-5 [&>*]:pointer-events-auto",
            chipsHidden && "hidden",
          )}
        >
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            aria-label={filtered ? t("guest.search.menuFiltered") : t("guest.search.menu")}
            aria-haspopup="dialog"
            className={cn(CHIP, filtered ? CHIP_FILTERED : CHIP_OFF)}
            data-search-filters
          >
            <LayoutGrid
              className="h-4 w-4 shrink-0"
              strokeWidth={HEADER_ICON_STROKE}
              aria-hidden
            />
            <span>{t("guest.search.menu")}</span>
          </button>
          <nav
            ref={chipsRef}
            aria-label={t("guest.search.families")}
            className="scrollbar-hide flex min-w-0 flex-1 items-center gap-2 overflow-x-auto overscroll-x-contain py-2 pr-3"
            data-search-chips
          >
            {/* Menu, All, then the families: Home's row (Pato, 2026-11-29,
                MESITA-5199: "its just all and then the places there is no
                nearby and popular"). No Saved since MESITA-4786. */}
            <button
              type="button"
              onClick={clearMapFamilies}
              aria-pressed={everyFamily}
              className={cn(CHIP, everyFamily ? CHIP_ON : CHIP_OFF)}
              data-search-chip-top
            >
              <FamilyMark name={EVERY_CHIP} size={16} className={CHIP_MARK} />
              <span>{EVERY_LABEL}</span>
            </button>
            {FILTERABLE_PLACE_FAMILIES.map((family) => {
              const on = filters.familyKeys.includes(family.key);
              return (
                <button
                  key={family.key}
                  type="button"
                  // Picking the lit family again goes back to All.
                  onClick={() => selectMapFamily(family.key)}
                  aria-pressed={on}
                  className={cn(CHIP, on ? CHIP_ON : CHIP_OFF)}
                >
                  <FamilyMark name={family.key} size={16} className={CHIP_MARK} />
                  <span>{family.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
        {hasOver ? (
          <div
            className={cn(
              "pointer-events-auto absolute inset-x-3 top-0 z-10 flex flex-col gap-2 pt-3",
            )}
            data-search-over-chips
          >
            {children}
          </div>
        ) : null}
      </div>
      <FamilyFilterSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        applied={filters.familyKeys}
        onApply={setMapFamilies}
      />
    </div>
  );
}
