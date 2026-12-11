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

/** The header wine (MESITA-6651; hot pink MESITA-6643, ink MESITA-6502):
 *  `--brand-pink-800`
 *  in globals.css, the header band's colour (`.guest-dark`), and the
 *  browser's theme-color on every guest page, so a phone's browser chrome
 *  runs into the band. A meta tag cannot read a CSS variable, hence the
 *  value twice; change both together. */
export const GUEST_PINK = "#940543";

/** THE WIDE TOP BAR (MESITA-6611, in place of the 96px side menu): from md
 *  a 72px ink band across the window's top (shell/TopBar). A page that
 *  fills the window under it (Home, Search) is this tall from md; the
 *  number is the bar's `h-18`, so change both together. */
export const WIDE_PAGE_H = "md:h-[calc(100dvh-4.5rem)]";
