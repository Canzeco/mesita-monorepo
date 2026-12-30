import { Tabs, type BottomTabBarProps } from "expo-router/js-tabs";
import { useEffect, useMemo } from "react";
import { StyleSheet } from "react-native";

import { TabBar, TabBarBoundary, type TabItem } from "@/components/tab-bar";
import { useCapabilities, useGate, useMyProfile } from "@/features/auth";
import { useMeNews } from "@/features/notifications";
import { useT } from "@/lib/i18n/useT";
import { WALLET_TABS, type WalletTabId } from "@/lib/route-map";
import { report } from "@/lib/report";
import i18n from "@/lib/i18n/config";

export { RouteError as ErrorBoundary } from "@/features/auth";

// MESITA WALLET'S FOUR PAGES AND ITS BAR (MESITA-8094; Pato, 2026-12-27: "Buy
// and Pay WHY NOT BOTH?", the bottom menu dark): Wallet · Buy · Pay · Me on
// Mesita's own drawn bar (components/tab-bar.tsx) in its dark tone. WALLET_TABS
// (lib/route-map.ts) is their order; the Record below does not compile without
// chrome for each. The marks are Pato's (2026-12-27): a wallet, the discount's
// percent inside a circle for Buy, a QR for Pay.
const CHROME: Record<WalletTabId, TabItem> = {
  wallet: { route: "(wallet)", get label() { return i18n.t("pay.wallet.title"); }, icon: "wallet" },
  buy: { route: "buy", get label() { return i18n.t("app.label.buy"); }, icon: "circle-percent" },
  pay: { route: "pay", get label() { return i18n.t("app.label.pay"); }, icon: "qr" },
  me: { route: "me", get label() { return i18n.t("app.label.me"); }, icon: "user" },
};

const ITEMS: readonly TabItem[] = WALLET_TABS.map((tab) => CHROME[tab]);
/** With Payments off (MESITA-7700) the bar is Wallet · Me; Buy and Pay redirect. */
const NO_PAYMENTS: readonly TabItem[] = ITEMS.filter((item) => item.route !== CHROME.buy.route && item.route !== CHROME.pay.route);

/** A page's own stack, once it is mounted. */
type Inner = { key?: string; index?: number; routes?: readonly { key?: string; name: string; params?: object }[] };
const innerOf = (route: object) => (route as { state?: Inner }).state;

function Bar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const { member } = useGate();
  const { payments } = useCapabilities();
  const items = useMemo(() => (payments ? ITEMS : NO_PAYMENTS), [payments]);
  const avatarUrl = useMyProfile().data?.avatarUrl ?? null;
  const unseen = useMeNews(member).total;
  const t = useT();
  const focused = state.routes[state.index];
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
  // THE BAR HIDES WHILE A BILL IS LIVE (MESITA-8094): the Pay tab's page asks
  // for it (app/(tabs)/pay/index.tsx), so nobody leaves a bill by a stray tap.
  if (StyleSheet.flatten(descriptors[focused.key]?.options.tabBarStyle)?.display === "none") return null;
  const press = (route: { key: string; name: string }, isFocused: boolean) => {
    const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
    if (event.defaultPrevented) return;
    // A TAP OPENS THE TAB'S FIRST PAGE (MESITA-6532): a tab whose stack has
    // pages pushed pops back to its first page, from that tab or another one.
    const inner = innerOf(route);
    const deep = inner?.key !== undefined && (inner.index ?? 0) > 0;
    if (deep) descriptors[route.key]?.navigation.dispatch({ type: "POP_TO_TOP", target: inner.key });
    if (!isFocused) navigateToTab(route.key);
  };
  return (
    <TabBarBoundary
      tone="dark"
      items={items}
      onError={(error) => report(error, { name: "tab-bar" })}
      onPick={(name) => {
        const route = state.routes.find((r) => r.name === name);
        if (route) navigateToTab(route.key);
      }}
    >
      <TabBar
        tone="dark"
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
    <Tabs backBehavior="firstRoute" tabBar={(props) => <Bar {...props} />} screenOptions={{ headerShown: false, animation: "none" }}>
      {WALLET_TABS.map((tab) => (
        <Tabs.Screen key={tab} name={CHROME[tab].route} />
      ))}
    </Tabs>
  );
}
