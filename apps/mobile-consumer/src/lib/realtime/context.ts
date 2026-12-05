import { createContext } from "react";

import type { LiveListeners } from "./live-channel";

/** The listeners of the guest's channel; null outside a provider. */
export const LiveListenersContext = createContext<LiveListeners | null>(null);

/** The feed's channel as a screen sees it: its listeners, a hold that keeps it
 *  joined while the screen is open, and whether it is joined now. */
export type LiveFeed = {
  listeners: LiveListeners;
  hold: () => () => void;
  joined: boolean;
};

/** The feed's channel; null outside a provider. */
export const LiveFeedContext = createContext<LiveFeed | null>(null);
