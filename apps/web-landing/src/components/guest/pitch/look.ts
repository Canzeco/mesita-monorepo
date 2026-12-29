// THE LIGHT PAGES' MEASURES (MESITA-8114, designs/three-pages): For
// Consumers, For Businesses and For Investors with its subpages. White
// ground, ink words, one 1200px column with 40px at each side (20px under
// lg). Colours are the design system's; the display sizes are the drawing's.

/** The centred column. */
export const WRAP =
  "mx-auto w-[calc(100%-40px)] max-w-[1200px] lg:w-[calc(100%-80px)]";
export const PAGE =
  "guest-web bg-ds-paper text-ds-ink flex min-h-full flex-col text-[17px] leading-7";
export const H1 =
  "text-[clamp(40px,5.5vw,80px)] leading-none font-bold tracking-[-0.042em] text-balance";
export const H2 =
  "text-[38px] leading-[1.04] font-bold tracking-[-0.036em] text-balance lg:text-[clamp(36px,4.2vw,60px)]";
export const H3 =
  "text-[26px] leading-8 font-bold tracking-[-0.022em] text-balance";
export const LEAD =
  "text-ds-muted text-[19px] leading-[29px] tracking-[-0.006em] text-pretty lg:text-[21px] lg:leading-8";
export const SMALL = "text-ds-muted text-[15px] leading-[22px]";

const BUTTON =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-full px-7 py-4 text-[17px] leading-6 font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-ds-ink focus-visible:ring-offset-2 active:opacity-ds-pressed";
export const PINK_BUTTON = `${BUTTON} bg-ds-tint text-ds-on-tint hover:opacity-90`;
export const GREY_BUTTON = `${BUTTON} bg-ds-page text-ds-ink hover:bg-ds-fill-strong`;
export const INK_BUTTON = `${BUTTON} bg-ds-ink text-ds-on-dark hover:opacity-90`;
