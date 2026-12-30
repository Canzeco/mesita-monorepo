import { Platform } from "react-native";

import { thisApp, type App } from "./other-app";

// WHAT EACH APP HAS (docs/mobile-app/two-apps.md). Where a shared screen
// differs, it asks a switch here, never the app's name. A new app fills its
// own row: the Record does not compile without it.

type AppFeatures = {
  /** THE ONE SWITCH THAT PUTS DISCOVERY BACK IN THE BAR
   *  (docs/mobile-app/mobile-discovery.md, MESITA-8122). On: Mesita's bar is
   *  Home · Search · Pay · Me and Pay lists every place. Off: the bar is
   *  Wallet · Buy · Pay · Me over the guest's own places, and Home and Search
   *  open only from Me's Discovery button. */
  discoveryInBar: boolean;
};

const APP_FEATURES: Record<App, AppFeatures> = {
  // Mesita on the web is the whole app, Discovery in its bar (Pato, MESITA-8138:
  // "Consumers only on web, Consumers Mini only on mobile"); the phone's stays
  // the prepay app until he turns it into the big one.
  consumer: { discoveryInBar: Platform.OS === "web" },
  business: { discoveryInBar: true },
};

export const features: AppFeatures = APP_FEATURES[thisApp];

/** Where a place's name leads: its page. */
export function placePath(placeId: string): string {
  return `/place/${encodeURIComponent(placeId)}`;
}
