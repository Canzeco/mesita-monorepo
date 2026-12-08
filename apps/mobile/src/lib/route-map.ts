// The bottom bar's tabs, in the order the bar lights them (MESITA-5109;
// hand-owned since the web guest app was deleted, MESITA-6289). The tab
// bar's items (app/(tabs)/_layout.tsx) are built from this order, and its
// CHROME is checked against it.
export const CONSUMER_TABS = [
  "home",
  "search",
  "pay",
  "bookings",
  "me",
] as const;

export type ConsumerTabId = (typeof CONSUMER_TABS)[number];
