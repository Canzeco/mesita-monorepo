import { colors } from "@/theme";

// EACH PLACE ITS OWN LOOK (Pato, 2026-12-26: "Each place its own"): a card's
// ground, the tone of what is written on it and the ring drawn behind. A place
// keeps its look wherever its card shows, so the guest finds it by color
// before reading its name. The app picks it; a place does not choose one yet.

export type CardLook = { ground: string; tone: "ink" | "onInk"; edge: string; ring: string; ringOpacity: number };

const LOOKS: readonly CardLook[] = [
  { ground: colors.brand, tone: "ink", edge: colors.brand, ring: colors.paper, ringOpacity: 0.22 },
  // The edge keeps a dark card apart from a dark panel.
  { ground: colors.ink, tone: "onInk", edge: colors.onInkLine, ring: colors.brand, ringOpacity: 0.4 },
  { ground: colors.cardBlush, tone: "ink", edge: colors.cardBlush, ring: colors.paper, ringOpacity: 0.6 },
];

/** Mesita's own card, where no place's look applies. */
export const PLAIN_LOOK: CardLook = { ground: colors.creditCard, tone: "onInk", edge: colors.creditCard, ring: colors.paper, ringOpacity: 0 };

export const lookOf = (placeId: string): CardLook => LOOKS[[...placeId].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 0) % LOOKS.length];
