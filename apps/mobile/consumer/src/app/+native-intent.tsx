import * as WebBrowser from "expo-web-browser";

import { captureShareLink, readLink, rememberTarget, setSession } from "@/features/auth";
import { forcePairState, PAIR_STATES_ON, readPairState } from "@/lib/pair-state";
import { queryClient } from "@/lib/query";
import { checkoutTakesLink } from "@/lib/web-return";

/** Every incoming link passes here: rewritten to a live route, and handed to
 *  auth, which keeps it only for a guest who is not signed in yet. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string | null {
  // `pnpm pair` forces a state, and the Maestro flows a gate, with a link.
  // Only the development and simulator builds honour either: TestFlight and
  // the store build have no such link (EXPO_PUBLIC_PAIR_STATES, eas.json).
  // A Stripe return while its checkout sheet is still open is the sheet's:
  // the screen that opened it reads it once (@/lib/web-return).
  if (checkoutTakesLink(path)) return null;
  const pair = readPairState(path);
  if (forcePairState(pair.state)) void queryClient.resetQueries();
  const link = readLink(pair.link, PAIR_STATES_ON);
  if (link.kind === "ignore") return null;
  // A mesita.ai page the app has no screen for (MESITA-6557): the in-app
  // browser, which never hands the link back to the app.
  if (link.kind === "browser") {
    void WebBrowser.openBrowserAsync(link.url).catch(() => undefined);
    return null;
  }
  if (link.kind === "gate") {
    setSession({ forced: link.gate });
    return "/";
  }
  // A friend's share link (`?s=`) is kept for sign-in and counted (MESITA-5060).
  void captureShareLink(pair.link);
  rememberTarget(link.remember ?? link.path);
  return link.path;
}
