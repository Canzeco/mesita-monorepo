// THE ONE WINDOW (MESITA-8263): the design system's Window. The screen behind
// wears `dim`; the card is `paper`, `radius-xl` and `shadow-float`. No blur.
export const DIM = "bg-ds-dim";
export const WINDOW =
  "rounded-ds-xl bg-ds-paper text-ds-ink shadow-ds-float relative overflow-hidden";
/** The close mark: a 30px grey circle inside a 44px target. */
export const CLOSE_MARK =
  "flex size-[30px] shrink-0 cursor-pointer items-center justify-center rounded-full transition outline-none focus-visible:ring-2 relative before:absolute before:-inset-[7px] [&_svg]:size-4";
