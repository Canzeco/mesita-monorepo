// What every Stripe Checkout of Mesita's looks like (MESITA-7563, Pato,
// 2026-12-20: "fucking images on checkouts remember"): the line's picture and
// Mesita's branding. Add a place set the look first (MESITA-5203, MESITA-7541);
// Premier, Commerce's debt and every later Checkout share it from here.


/** Mesita's app icon, a PNG mesita.ai serves: the picture when there is no place photo. */
export const CHECKOUT_IMAGE = "https://mesita.ai/apple-icon";

/** Mesita's mark on Stripe's page, its ink button and rounded edges. */
export const CHECKOUT_BRANDING = {
  display_name: "Mesita",
  icon: { type: "url", url: "https://mesita.ai/guest/mesita-icon.png" },
  button_color: "#191116",
  background_color: "#ffffff",
  border_style: "rounded",
  font_family: "inter",
} as const;

/** The line's `images`: the place's own photo (Mesita's storage, https, a
 *  length Stripe takes), else Mesita's icon. Always one picture. Pure. */
export function checkoutImages(photo: unknown): string[] {
  return typeof photo === "string" && photo.startsWith("https://") && photo.length <= 2048 ? [photo] : [CHECKOUT_IMAGE];
}
