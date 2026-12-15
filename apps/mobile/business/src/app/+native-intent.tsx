import * as WebBrowser from "expo-web-browser";

import { readLink, rememberTarget, setSession } from "@/features/auth";
import { forcePairState, PAIR_STATES_ON, readPairState } from "@/lib/pair-state";
import { queryClient } from "@/lib/query";
import { checkoutTakesLink } from "@/lib/web-return";

/** Every link into Mesita Business passes here (features/auth/links.ts
 *  readBusinessLink): its own pages, business.mesita.ai's by their web
 *  names, and the dev builds' forced gates. A mesita.ai page is Mesita's and
 *  opens in the browser. A Stripe return while its sheet is open is the
 *  sheet's (@/lib/web-return). */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string | null {
  if (checkoutTakesLink(path)) return null;
  const pair = readPairState(path);
  if (forcePairState(pair.state)) void queryClient.resetQueries();
  const link = readLink(pair.link, PAIR_STATES_ON);
  if (link.kind === "ignore") return null;
  if (link.kind === "browser") {
    void WebBrowser.openBrowserAsync(link.url).catch(() => undefined);
    return null;
  }
  if (link.kind === "gate") {
    setSession({ forced: link.gate });
    return "/";
  }
  rememberTarget(link.remember ?? link.path);
  return link.path;
}
