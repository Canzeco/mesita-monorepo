// The guest web's chrome constants (MESITA-6435).

/** The phone's bottom bar sits over the page (the old scale's 40). */
export const Z_BOTTOM_NAV = "z-40";

/** ONE HEADER HEIGHT (MESITA-5210): 56px, 8px over and under a 40px
 *  control. The phone app's twin is HEADER_HEIGHT. */
export const HEADER_BAND_HEIGHT = "h-14";

/** The browser's theme-color on every guest page (MESITA-6921): wine, so a
 *  phone's browser chrome and an installed app's title bar run into the wine
 *  header and menus. */
export const GUEST_PINK = "#940543";

/** THE WIDE TOP MENU (MESITA-6886): from md a 72px bar runs across the window's top (shell/TopBar), so a page
 *  that fills the window (Discover) is the window's height less the bar. */
export const WIDE_PAGE_H = "md:h-[calc(100dvh-72px)]";
