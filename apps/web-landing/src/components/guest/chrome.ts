// The guest web's chrome constants (MESITA-6435), imported from the old guest
// web: lib/z-index.ts (Z_BOTTOM_NAV only), components/consumer/nav/
// header-size.ts and components/brand/home-wordmark.ts.

/** The phone's bottom bar sits over the page (the old scale's 40). */
export const Z_BOTTOM_NAV = "z-40";

/** ONE HEADER HEIGHT (MESITA-5210): 56px, 8px over and under a 40px
 *  control. The phone app's twin is HEADER_HEIGHT. */
export const HEADER_BAND_HEIGHT = "h-14";

/** The word "Mesita" as the phone app's Home header writes it
 *  (MESITA-4830): set as type in Outfit 700 (brand.json type.wordmark,
 *  loaded as --font-wordmark by app/layout.tsx), 30px, tight. The Beta tag
 *  sits inside this span and takes the word's size and colour; nowrap keeps
 *  word and tag on one line. */
export const HOME_WORDMARK_CLASS =
  "font-wordmark text-foreground shrink-0 text-3xl leading-none font-bold tracking-[-0.03em] whitespace-nowrap select-none";

/** The browser's theme-color on every guest page: wine again since
 *  MESITA-6921 (the phone header went wine); white MESITA-6686 to 6921
 *  (Pato: "remove the stupid wine color header"; wine #940543 since
 *  MESITA-6651), so a phone's browser chrome and an installed app's title bar
 *  run into the white bands (`.guest-dark` in globals.css). */
export const GUEST_PINK = "#940543";

/** THE WIDE TOP MENU (MESITA-6886, in place of MESITA-6884's side menu):
 *  from md a 72px bar runs across the window's top (shell/TopBar), so a page
 *  that fills the window (Discover) is the window's height less the bar. */
export const WIDE_PAGE_H = "md:h-[calc(100dvh-72px)]";
