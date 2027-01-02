// The guest web's chrome constants (MESITA-6435).

import { DS_COLOR } from "@/generated/design-system";

/** The bar of a place being added sits over the page. */
export const Z_FOOT_BAR = "z-40";

/** ONE HEADER HEIGHT (MESITA-5210): 56px, 8px over and under a 40px
 *  control. The phone app's twin is HEADER_HEIGHT. */
export const HEADER_BAND_HEIGHT = "h-14";

/** The browser's theme-color on every guest page: the bars' `ink`
 *  (the design system's, MESITA-7625; dark since MESITA-7442), so an
 *  installed app's title bar is one with the top bar; never wine (Pato,
 *  MESITA-7155). */
export const GUEST_THEME_COLOR = DS_COLOR.ink;

/** FROM lg THE MENU IS A 64px BAR AT THE TOP (shell/TopBar, MESITA-7434), so a
 *  page that fills the window (Discover) is the window's height less the bar;
 *  below it the page is the whole window. */
export const WIDE_PAGE_H = "lg:h-[calc(100dvh-4rem)]";
