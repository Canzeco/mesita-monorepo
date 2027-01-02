import { createContext } from "react";

import type { LiveListeners } from "./live-channel";

/** The listeners of the guest's channel; null outside a provider. */
export const LiveListenersContext = createContext<LiveListeners | null>(null);
