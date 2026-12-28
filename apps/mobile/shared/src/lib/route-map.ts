// The bottom bar's tabs, in the order the bar lights them (MESITA-5109;
// hand-owned, MESITA-6289). The tab
// bar's items (app/(tabs)/_layout.tsx) are built from this order, and its
// CHROME is checked against it.
export const CONSUMER_TABS = [
  "home",
  "search",
  "pay",
  "me",
] as const;

/** Mesita Mini's (MESITA-8063, MESITA-8094): the cards, buying credits,
 *  paying a bill, the guest. */
export const MINI_TABS = ["wallet", "buy", "pay", "me"] as const;

export type MiniTabId = (typeof MINI_TABS)[number];

export type ConsumerTabId = (typeof CONSUMER_TABS)[number];
