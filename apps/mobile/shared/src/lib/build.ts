import Constants from "expo-constants";
import * as Updates from "expo-updates";

/** The contract number this JavaScript was written for (docs/mobile-app/surviving-backend-changes.md).
 *  Raise it when a backend answer it needs changes shape. 2: the functions'
 *  names lost -web- (MESITA-5492); builds sending 1 call the old names, and
 *  MOBILE_MIN_CONTRACT=2 sends them to the update screen (MESITA-5878). */
export const CONTRACT = 2;

/** Store release 1 has not shipped: every tester's build, production variant
 *  included, comes from TestFlight or the Expo builds page. Flip it together
 *  with MOBILE_STORE_RELEASE in scripts/release.mjs when store release 1 ships. */
export const STORE_RELEASED = false;

export const variant: string = Constants.expoConfig?.extra?.variant ?? "production";

/** Names the JavaScript running: a published update, or the binary's own. */
export const updateId = Updates.updateId ?? `embedded-${Constants.expoConfig?.version ?? "0"}`;

/** Persisted reads are dropped when this changes. */
export const dataVersion = `${CONTRACT}:${updateId}`;
