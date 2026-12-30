// The bottom bar's tabs, in the order the bar lights them (MESITA-5109;
// hand-owned, MESITA-6289). Each app's tab bar (its app/(tabs)/_layout.tsx) is
// built from its list here, and does not compile without chrome for each.

/** Mesita's bar (MESITA-8174): Guide, finding a place, paying, the guest's
 *  cards, the guest. `home` is Guide's id. */
export const CONSUMER_TABS = ["home", "search", "pay", "wallet", "me"] as const;
export type ConsumerTabId = (typeof CONSUMER_TABS)[number];

/** Mesita Wallet's bar (MESITA-8094, MESITA-8153): the guest's cards, buying
 *  credits, paying a bill, the guest. */
export const WALLET_TABS = ["wallet", "buy", "pay", "me"] as const;
export type WalletTabId = (typeof WALLET_TABS)[number];
