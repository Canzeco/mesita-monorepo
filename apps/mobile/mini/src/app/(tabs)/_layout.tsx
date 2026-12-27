import { Tabs, type BottomTabBarProps } from "expo-router/js-tabs";
import { useEffect } from "react";

import { MINI_TABS, type MiniTabId } from "@/lib/route-map";

export { RouteError as ErrorBoundary } from "@/features/auth";

// MESITA MINI'S THREE PAGES (MESITA-8063): Wallet, Pay, Me. There is no bottom
// bar (Pato, 2026-12-26): each page wears Mini's header, whose wordmark opens
// the Wallet and whose two pills open Pay and Me (components/mini-header.tsx).
// MINI_TABS (lib/route-map.ts) is their order; the Record below does not
// compile without a route for each.
const ROUTE: Record<MiniTabId, string> = { wallet: "(wallet)", pay: "pay", me: "me" };

/** A page's own stack, once it is mounted. */
type Inner = { key?: string; index?: number; routes?: readonly { key?: string; name: string; params?: object }[] };
const innerOf = (route: object) => (route as { state?: Inner }).state;

/** Draws nothing. It only keeps a page's first screen under its others. */
function NoBar({ state, descriptors }: BottomTabBarProps) {
  // A PAGE'S OWN SCREEN IS ALWAYS UNDER ITS OTHERS (MESITA-7172, Pato: "when i
  // click me, open the me page, not a nested page"). A link or a push that
  // opens Me straight on a nested page leaves it alone in the stack, with no
  // Back. Its own page goes beneath it.
  useEffect(() => {
    for (const route of state.routes) {
      const inner = innerOf(route);
      if (!inner?.key || !inner.routes?.length || inner.routes[0].name === "index") continue;
      // The router takes only a whole state: every page with its key.
      const routes = [{ key: `index:${inner.key}`, name: "index" }, ...inner.routes.filter((page) => page.name !== "index")];
      descriptors[route.key]?.navigation.dispatch({ type: "RESET", target: inner.key, payload: { ...inner, index: routes.length - 1, routes } });
    }
  }, [state, descriptors]);
  return null;
}

export default function TabsLayout() {
  return (
    <Tabs backBehavior="firstRoute" tabBar={(props) => <NoBar {...props} />} screenOptions={{ headerShown: false, animation: "none" }}>
      {MINI_TABS.map((tab) => (
        <Tabs.Screen key={tab} name={ROUTE[tab]} />
      ))}
    </Tabs>
  );
}
