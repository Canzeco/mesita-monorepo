import Constants from "expo-constants";
import * as WebBrowser from "expo-web-browser";
import { Linking } from "react-native";

// THE OTHER APP (docs/mobile-app/two-apps.md, MESITA-6832). Mesita and Mesita
// Business are two apps on one account. Mesita Business is not in the stores
// yet (MESITA-7577), so Mesita always opens the same page on
// business.mesita.ai, in the in-app browser. Mesita Business still opens Mesita by its scheme
// (app.config.ts `extra.otherScheme`) when it is installed, else the web.

/** Mesita, Mesita Business and Mesita Wallet, the guest's own places alone (MESITA-8063). */
export type App = "consumer" | "business" | "wallet";

/** Which app this binary is (`extra.app`, shared/app-config.js). */
const named: unknown = Constants.expoConfig?.extra?.app;
export const thisApp: App = named === "business" || named === "wallet" ? named : "consumer";

const otherScheme: string | null = Constants.expoConfig?.extra?.otherScheme ?? null;

/** Opens `web` (Mesita Wallet never: it names no other app); from Mesita Business, `path` in Mesita first when it is installed. */
export async function openOtherApp(path: string, web: string): Promise<void> {
  if (otherScheme && thisApp === "business") {
    try {
      await Linking.openURL(`${otherScheme}://${path.replace(/^\//, "")}`);
      return;
    } catch {
      // Not installed: the web page below.
    }
  }
  if (thisApp === "wallet") return;
  await WebBrowser.openBrowserAsync(web).catch(() => undefined);
}

/** Activity's sub-pages, which live under /activity on the web (MESITA-7147). */
const ACTIVITY = ["customers", "views", "likes", "bookings", "reward-events", "vouchers", "past-bids", "advances", "bills", "gifts", "card-payments", "payouts"];

/** A Mesita Business page's address (`/business/place/<id>/bids?open=…`) on
 *  business.mesita.ai, the web console's own names: Activity's sub-pages
 *  under /activity, Card payments as /money. An older notice's `reward-events` is Bills. */
export function businessWebUrl(path: string): string {
  const [bare, query] = path.split("?");
  const rest = bare.replace(/^\/business\/?/, "");
  const web = rest.replace(/^place\/([^/]+)(?:\/([a-z-]+))?/, (_, id: string, tab?: string) => {
    if (!tab) return `places/${id}`;
    if (!ACTIVITY.includes(tab)) return `places/${id}/${tab}`;
    return `places/${id}/activity/${tab === "card-payments" ? "money" : tab === "reward-events" ? "bills" : tab}`;
  });
  return `https://business.mesita.ai/${web === "" ? "places" : web}${query ? `?${query}` : ""}`;
}
