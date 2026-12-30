"use client";

import { cn } from "../../lib/cn";
import { usePlaceProfileT, type PlaceProfileCatalogKey } from "../../i18n";


// The KEYS are addresses (and map to places.products); only the LABELS are
// the words a guest reads. "Menu" (Pato, MESITA-3318, 2026-11-06: "call
// Products Menu instead"). It read "Products" from MESITA-2618 (Pato then:
// "don't call it menu for the moment. call it products. its cleaner") and
// "Menu" from 2026-08-22 to 2026-10-21 before that; he flips this word, so
// read the live label here.
// NO SOON IN THE STRIP (Pato, MESITA-2631: "remove the products and rewards
// soon directly it looks like shit. just when opening the view, you mention
// this is for soon"). The Menu tab's screen is the Soon screen; the strip
// draws only the four labels. The same strip on
// admin Preview and consumer.
// SOCIAL IS THE FOURTH (Pato, MESITA-3417: "add a section for social.
// Overview Menu Reviews Social. social is just the notifications for one
// given place"): who viewed and saved this place, drawn by the host.
// REWARDS LEFT THE STRIP (Pato, MESITA-3412: "Remove rewards from the
// view. Rewards modal opens when you click either prepay or pay"): the
// Rewards page is the host's sheet off Prepay and Pay now, so the strip is
// three. Every place has the three, Enriched or not; the Enrich vote is the top of
// Overview, never a tab of its own (MESITA-2332).
// OVERVIEW · MENU · REVIEWS · PROMOS (Pato, MESITA-3323: "change order:
// Overview Menu Reviews Promos/Deals (maybe Promos is the best)"; Reviews
// came before Menu until then): Menu is the Soon screen and Promos lists
// the money products the place has on, the six vouchers as Prepayment
// promos (the key stays `vouchers`). It read
// Deals for one evening (MESITA-3322), Vouchers from MESITA-3299, when the
// discount product left, and Rewards from MESITA-3201 before that. The paid tier was
// the fourth tab (MESITA-2861, called Premier, then Business); it is the host's
// Upgrade sheet now, off the Upgrade tile.
// MENU IS LAST WHILE IT IS SOON (Pato, MESITA-3983: "Move menu to the last.
// i know its weird, but since its in soon, to the last. Overview Reviews
// Social Menu"): the three live screens first, the Soon screen after them.
export type PlaceTab = "place" | "reviews" | "products" | "social";

type PlaceTabDef = {
  key: PlaceTab;
  label: PlaceProfileCatalogKey;
};

const CORE_TABS = [
  { key: "place", label: "wordOverview" },
  { key: "reviews", label: "wordReviews" },
  { key: "social", label: "wordSocial" },
  { key: "products", label: "wordMenu" },
] as const satisfies ReadonlyArray<PlaceTabDef>;

function placeTabs(): readonly PlaceTabDef[] {
  return CORE_TABS;
}

export function PlaceTabBar({
  tab,
  onChange,
  className,
}: {
  tab: PlaceTab;
  onChange: (t: PlaceTab) => void;
  className?: string;
}) {
  const word = usePlaceProfileT();
  const tabs = placeTabs();
  return (
    // Inside PlaceDetailBody's sticky block (PLACE_STICKY_BLOCK_CLASS,
    // MESITA-3330) under the Mesita row, so the tabs stay reachable while
    // the user is deep in a tab's content; the block is solid bg-card so
    // scrolled content can't bleed through. The page wash stays below.
    <nav
      className={cn("bg-card border-border grid grid-cols-4 border-b px-1", className)}
      aria-label={word("wordPlaceSections")}
    >
      {tabs.map((t) => {
        const active = t.key === tab;
        return (
          <button
            key={t.key}
            type="button"
            onClick={() => onChange(t.key)}
            aria-current={active ? "true" : undefined}
            className={cn(
              // 13px on a normal line; plain Tailwind, the package draws no
              // host utility (MESITA-3379).
              "-mb-px flex items-center justify-center border-b-[3px] px-0.5 py-3 text-center text-ds-footnote leading-normal tracking-wide transition",
              // THE SELECTED TAB IS UNMISTAKABLE (Pato, MESITA-2671: "it must
              // be a lot clearer that one screen is selected, it's too
              // light"): a 3px underline (2px until MESITA-2675) and a bold
              // label; the rest muted, medium. BLUE (Pato, MESITA-2699: "use
              // blue to highlight overview or the selected section … maybe
              // its too hidden"): it was blue-600; now the system's tint-text,
              // the phone's lit tab (MESITA-7618).
              active
                ? "border-ds-tint-text font-bold text-ds-tint-text"
                : "text-muted-foreground hover:text-foreground border-transparent font-semibold",
            )}
          >
            {word(t.label)}
          </button>
        );
      })}
    </nav>
  );
}
