// The bottom bar's tabs, in the order the bar lights them (MESITA-5109;
// hand-owned, MESITA-6289). The tab
// bar's items (app/(tabs)/_layout.tsx) are built from this order, and its
// CHROME is checked against it. This is Mesita's bar with Discovery in it
// (features.discoveryInBar, lib/app-features.ts); today it is hidden in Me and
// Mesita wears HIDDEN_DISCOVERY_TABS (MESITA-8122).
export const CONSUMER_TABS = [
  "home",
  "search",
  "pay",
  "me",
] as const;

/** Mesita's bar today, with Discovery hidden in Me (MESITA-8122): the cards,
 *  buying credits, paying a bill, the guest. */
export const HIDDEN_DISCOVERY_TABS = ["wallet", "buy", "pay", "me"] as const;

export type CardsTabId = (typeof HIDDEN_DISCOVERY_TABS)[number];

export type ConsumerTabId = (typeof CONSUMER_TABS)[number];
