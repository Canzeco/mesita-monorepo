import type { Viewport } from "next";

// The guest web's chrome constants (MESITA-6435).

/** The phone's bottom bar sits over the page (the old scale's 40). */
export const Z_BOTTOM_NAV = "z-40";

/** ONE HEADER HEIGHT (MESITA-5210): 56px, 8px over and under a 40px
 *  control. The phone app's twin is HEADER_HEIGHT. */
export const HEADER_BAND_HEIGHT = "h-14";

/** The browser's theme-color on every guest page: the bars' `ink`
 *  (the design system's, MESITA-7625; dark since MESITA-7442), so an
 *  installed app's title bar is one with the top bar; never wine (Pato,
 *  MESITA-7155). A literal: the viewport meta cannot read a CSS variable. */
export const GUEST_THEME_COLOR = "#1a0708";

/** The pages with the light header (For Consumers, For Businesses, For
 *  Investors; MESITA-8114): the browser's chrome is white with it. */
export const lightViewport: Viewport = { themeColor: "#ffffff" };

/** FROM lg THE MENU IS A 64px BAR AT THE TOP (shell/TopBar, MESITA-7434), so a
 *  page that fills the window (Discover) is the window's height less the bar;
 *  below it the page leaves the bottom bar its room (MESITA-7103). */
export const WIDE_PAGE_H = "lg:h-[calc(100dvh-4rem)]";
