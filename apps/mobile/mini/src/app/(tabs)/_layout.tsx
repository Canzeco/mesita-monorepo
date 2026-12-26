import { Tabs, type BottomTabBarProps } from "expo-router/js-tabs";
import { useEffect, useMemo } from "react";

import { TabBar, TabBarBoundary, type TabItem } from "@/components/tab-bar";
import { useCapabilities, useGate, useMyProfile } from "@/features/auth";
import { useMeNews } from "@/features/notifications";
import { useT } from "@/lib/i18n/useT";
import { MINI_TABS, type MiniTabId } from "@/lib/route-map";
import { report } from "@/lib/report";
import i18n from "@/lib/i18n/config";

export { RouteError as ErrorBoundary } from "@/features/auth";

// MESITA MINI'S THREE TABS (MESITA-8063): Wallet, Pay, Me, on the one bar Mesita
// draws. MINI_TABS (lib/route-map.ts) is their order; the Record below does
// not compile without a chrome for each.
const CHROME: Record<MiniTabId, TabItem> = {
  wallet: { route: "(wallet)", get label() { return i18n.t("pay.mini.wallet"); }, icon: "wallet" },
  pay: { route: "pay", get label() { return i18n.t("app.label.pay"); }, icon: "qr" },
  me: { route: "me", get label() { return i18n.t("app.label.me"); }, icon: "user" },
};

const ITEMS: readonly TabItem[] = MINI_TABS.map((tab) => CHROME[tab]);

/** A tab's own stack, once it is mounted. */
type Inner = { key?: string; index?: number; routes?: readonly { key?: string; name: string; params?: object }[] };
const innerOf = (route: object) => (route as { state?: Inner }).state;

function Bar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const { member } = useGate();
  // MESITA-7700: with Payments off the bar has no Pay tab; its route redirects.
  const { payments } = useCapabilities();
  const items = useMemo(() => (payments ? ITEMS : ITEMS.filter((item) => item.route !== CHROME.pay.route)), [payments]);
  const avatarUrl = useMyProfile().data?.avatarUrl ?? null;
  const unseen = useMeNews(member).total;
  const t = useT();
  const focused = state.routes[state.index];
  // A TAB'S OWN PAGE IS ALWAYS UNDER ITS PAGES (MESITA-7172, Pato: "when i
  // click me, open the me page, not a nested page"). A link or a push that
  // opens a tab straight on a nested page leaves it alone in the stack: the
  // pop below then ended on it, with no Back. Its own page goes beneath it.
  useEffect(() => {
    for (const route of state.routes) {
      const inner = innerOf(route);
      if (!inner?.key || !inner.routes?.length || inner.routes[0].name === "index") continue;
      // The router takes only a whole state: every page with its key.
      const routes = [{ key: `index:${inner.key}`, name: "index" }, ...inner.routes.filter((page) => page.name !== "index")];
      descriptors[route.key]?.navigation.dispatch({ type: "RESET", target: inner.key, payload: { ...inner, index: routes.length - 1, routes } });
    }
  }, [state, descriptors]);
  const press = (route: { key: string; name: string }, isFocused: boolean) => {
    const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
    if (event.defaultPrevented) return;
    // A TAP OPENS THE TAB'S FIRST PAGE (MESITA-6532, Pato: "when i click me,
    // i get redirected to referrals, not me"): a tab whose stack has pages
    // pushed pops back to its first page, from that tab or another one.
    const inner = innerOf(route);
    const deep = inner?.key !== undefined && (inner.index ?? 0) > 0;
    if (deep) descriptors[route.key]?.navigation.dispatch({ type: "POP_TO_TOP", target: inner.key });
    if (isFocused && !deep) return;
    if (!isFocused) navigateToTab(route.key);
  };
  return (
    <TabBarBoundary
      items={items}
      onError={(error) => report(error, { name: "tab-bar" })}
      onPick={(name) => {
        const route = state.routes.find((r) => r.name === name);
        if (route) navigateToTab(route.key);
      }}
    >
      <TabBar
        items={items}
        routes={state.routes}
        focusedKey={focused.key}
        onPress={press}
        avatarUrl={avatarUrl}
        unseen={unseen}
        unseenSpoken={t("me.spoken.unseen", { count: unseen })}
      />
    </TabBarBoundary>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      backBehavior="firstRoute"
      tabBar={(props) => <Bar {...props} />}
      screenOptions={{ headerShown: false, animation: "none" }}
    >
      <Tabs.Screen name="(wallet)" />
      <Tabs.Screen name="pay" />
      <Tabs.Screen name="me" />
    </Tabs>
  );
}
