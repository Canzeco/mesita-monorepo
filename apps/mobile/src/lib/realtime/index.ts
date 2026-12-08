// The phone's Realtime (MESITA-5814): one channel per signed-in guest (and a
// running bill's public topic on the same socket), opened only here. Screens
// listen with the hooks; the root layout mounts the provider.

export { useLiveConnected, useLiveEvent, useLiveFeed } from "./hooks";
export { wakeableSleep, type LiveEvent, type LiveHandler } from "./live-channel";
export { RealtimeProvider } from "./provider";
// The Pay Bill screen's public bill topic (MESITA-5939).
export { useLiveBill, type LiveBill } from "./use-live-bill";
export type { BillTypingPreview } from "./bill-channel";
// A place's private topic, for the Business side's Monitor (MESITA-6360).
export { useLivePlace } from "./use-live-place";

/** The kinds the server sends on the guest's topic. */
export const LIVE = {
  /** A consumer_notifications row was written (MESITA-5794). */
  notification: "notification",
  /** A reservation's shown status can have changed; `id` is it (MESITA-5800). */
  reservation: "reservation",
  /** The guest's money at a place changed; `id` is the place (MESITA-5803). */
  balance: "balance",
  /** A voucher purchase changed status; `id` is the purchase (MESITA-5803). */
  purchase: "purchase",
} as const;
