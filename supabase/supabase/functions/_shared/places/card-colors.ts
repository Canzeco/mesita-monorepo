// THE EIGHT COLOURS OF A PLACE'S CARD (MESITA-8097; Pato, 2026-12-28: "8
// opciones de colores … bien claritos"). A place keeps one key of this list
// (place_settings.card_color), never a hex: the hex is the design system's
// place-card-* token of the same name.
//
// ONE source, read by the server, the Business console and the phone: copied
// byte-identical to supabase/supabase/functions/_shared/places/card-colors.ts
// and apps/mobile/shared/src/generated/shared/lib/card-colors.ts by
// `deno task sync-shared`; never edit a copy. The SQL twin is the CHECK
// place_settings_card_color_check. It imports nothing.

export const CARD_COLORS = ["pink", "peach", "yellow", "green", "teal", "blue", "lilac", "grey"] as const;
export type CardColor = (typeof CARD_COLORS)[number];

/** What a place with no colour, or one this app does not know, is drawn on. */
export const DEFAULT_CARD_COLOR: CardColor = "pink";

export function isCardColor(raw: unknown): raw is CardColor {
  return typeof raw === "string" && (CARD_COLORS as readonly string[]).includes(raw);
}

export function cardColorOf(raw: unknown): CardColor {
  return isCardColor(raw) ? raw : DEFAULT_CARD_COLOR;
}
