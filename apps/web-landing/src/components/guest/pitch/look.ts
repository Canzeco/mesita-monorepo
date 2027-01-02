// THE LIGHT PAGES' MEASURES (MESITA-8114, MESITA-8123): the Mesita page
// and the thesis. White
// ground, ink words, one 1200px column with 40px at each side (20px under
// lg). Colours are the design system's; the display sizes are the drawing's.

/** The centred column. */
export const WRAP =
  "mx-auto w-[calc(100%-40px)] max-w-[1200px] lg:w-[calc(100%-80px)]";
export const PAGE =
  "guest-web bg-ds-paper text-ds-ink flex min-h-full flex-col text-ds-body leading-7";
export const H2 =
  "text-ds-large-title font-bold text-balance lg:text-[clamp(36px,4.2vw,60px)]";
export const SMALL = "text-ds-muted text-ds-subhead";


/** The Mesita page's buttons (MESITA-8127): one size, set by the row that
 *  holds them, two equal columns as wide as the phone drawn under them. */
export const BUTTON_ROW =
  "mt-6 grid w-full max-w-[320px] grid-cols-2 gap-3 lg:max-w-[340px]";
