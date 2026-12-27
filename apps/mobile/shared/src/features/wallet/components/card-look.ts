import { colors } from "@/theme";

// A CARD'S LOOK (Pato, 2026-12-26: "use minimal and keep shit cleaner"): in
// Mesita Mini every card is white with a thin edge and dark words, so the
// place's picture and the numbers are what the guest sees. Mesita's own
// loyalty card keeps the credit card's pink.

type CardLook = { ground: string; tone: "ink" | "onInk"; edge: string };

export const MINI_LOOK: CardLook = { ground: colors.paper, tone: "ink", edge: colors.border };
export const PLAIN_LOOK: CardLook = { ground: colors.creditCard, tone: "onInk", edge: colors.creditCard };
