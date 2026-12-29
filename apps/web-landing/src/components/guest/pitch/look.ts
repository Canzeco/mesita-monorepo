// THE LIGHT PAGES' MEASURES (MESITA-8114, MESITA-8123): the Mesita page
// and the thesis. White
// ground, ink words, one 1200px column with 40px at each side (20px under
// lg). Colours are the design system's; the display sizes are the drawing's.

/** The centred column. */
export const WRAP =
  "mx-auto w-[calc(100%-40px)] max-w-[1200px] lg:w-[calc(100%-80px)]";
export const PAGE =
  "guest-web bg-ds-paper text-ds-ink flex min-h-full flex-col text-[17px] leading-7";
export const H2 =
  "text-[38px] leading-[1.04] font-bold tracking-[-0.036em] text-balance lg:text-[clamp(36px,4.2vw,60px)]";
export const SMALL = "text-ds-muted text-[15px] leading-[22px]";

/** A wide photo with round corners: near a square on a phone, 2:1 from lg. */
export const PICTURE =
  "relative block aspect-[1.15] overflow-hidden rounded-[28px] lg:aspect-[2] lg:rounded-[36px]";
export const PICTURE_SIZES = "(min-width: 1024px) 1200px, 170vw";

const BUTTON =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-full px-7 py-4 text-[17px] leading-6 font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-ds-ink focus-visible:ring-offset-2 active:opacity-ds-pressed";
export const PINK_BUTTON = `${BUTTON} bg-ds-tint text-ds-on-tint hover:opacity-90`;

/** The Mesita page's buttons (MESITA-8127): one size, set by the row that
 *  holds them, two equal columns as wide as the phone drawn under them. */
export const BUTTON_ROW =
  "mt-6 grid w-full max-w-[320px] grid-cols-2 gap-3 lg:max-w-[340px]";
const ROW_BUTTON =
  "flex h-[50px] w-full cursor-pointer items-center justify-center gap-2 rounded-full px-1 text-[16px] leading-[22px] font-semibold whitespace-nowrap transition outline-none focus-visible:ring-2 focus-visible:ring-ds-ink focus-visible:ring-offset-2 active:opacity-ds-pressed lg:text-[17px]";
export const ROW_PINK = `${ROW_BUTTON} bg-ds-tint text-ds-on-tint hover:opacity-90`;
/** Get in Touch and Contact are white, never pink and never a store's ink
 *  (Pato, 2026-12-29, MESITA-8128). */
export const ROW_CONTACT = `${ROW_BUTTON} bg-ds-paper text-ds-ink inset-ring-[1.5px] inset-ring-ds-ink hover:bg-ds-fill`;
export const ROW_INK = `${ROW_BUTTON} bg-ds-ink text-ds-on-dark hover:opacity-90`;
