import Constants from "expo-constants";
import * as WebBrowser from "expo-web-browser";
import { Linking } from "react-native";

// THE OTHER APP (docs/mobile-app/two-apps.md, MESITA-6832). Mesita and Mesita
// Business are two store apps on one account. Each opens the other by its
// scheme (app.config.ts `extra.otherScheme`, the same variant's) when it is
// installed; when it is not, the same page on the web opens in the in-app
// browser, and that page offers the download.

/** Which app this binary is: the guest's or a place's. */
export const thisApp: "consumer" | "business" = Constants.expoConfig?.extra?.app === "business" ? "business" : "consumer";

const otherScheme: string | null = Constants.expoConfig?.extra?.otherScheme ?? null;

/** Opens `path` (`/business/claim/<id>`, `/`) in the other app, else `web`. */
export async function openOtherApp(path: string, web: string): Promise<void> {
  if (otherScheme) {
    try {
      await Linking.openURL(`${otherScheme}://${path.replace(/^\//, "")}`);
      return;
    } catch {
      // Not installed: the web page below.
    }
  }
  await WebBrowser.openBrowserAsync(web).catch(() => undefined);
}

/** A Mesita Business page's address (`/business/place/<id>/bids?open=…`) on
 *  business.mesita.ai, the web console's own names (Card payments is /money). */
export function businessWebUrl(path: string): string {
  const [bare, query] = path.split("?");
  const rest = bare.replace(/^\/business\/?/, "");
  const web = rest
    .replace(/^place\/([^/]+)(\/card-payments)?/, (_, id: string, money?: string) => `places/${id}${money ? "/money" : ""}`)
    .replace(/^claim\//, "claim/");
  return `https://business.mesita.ai/${web === "" ? "places" : web}${query ? `?${query}` : ""}`;
}
