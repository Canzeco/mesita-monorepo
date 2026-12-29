import { Tabs, type BottomTabBarProps } from "expo-router/js-tabs";
import { useEffect, useMemo } from "react";

import { TabBar, TabBarBoundary, type TabItem } from "@/components/tab-bar";
import { useCapabilities, useGate, useMyProfile } from "@/features/auth";
import { useActiveLocation } from "@/features/discovery";
import { useMeNews } from "@/features/notifications";
import { useWarmBids } from "@/features/pay";
import { useT } from "@/lib/i18n/useT";
import { features } from "@/lib/app-features";
import { CONSUMER_TABS, HIDDEN_DISCOVERY_TABS, type CardsTabId, type ConsumerTabId } from "@/lib/route-map";
import { report } from "@/lib/report";
import i18n from "@/lib/i18n/config";

export { RouteError as ErrorBoundary } from "@/features/auth";

// THE DRAWN BAR (Pato, 2026-11-28, MESITA-5102): JavaScript tabs with
// Mesita's own bar, not the system's glass one. CONSUMER_TABS
// (lib/route-map.ts, MESITA-5109) is the bar's tab list, in order. THE BAR IS
// WALLET · BUY · PAY · ME, dark (Pato, 2026-12-28, MESITA-8122: "Mesita.
// (Wallet. Buy. Pay. Me)"), and Home and Search are inside
// Me's Discovery; features.discoveryInBar (lib/app-features.ts) puts back
// Home · Search · Pay · Me (MESITA-6688). The chrome below (the expo-router segment
// name, the label, the icon) is set here; CHROME's keys are checked against
// the list below, so a tab added, dropped or reordered in one place
// fails loudly here.
const CHROME: Record<ConsumerTabId | CardsTabId, TabItem> = {
  // The Wallet and Home are both the page at `/` ((home)/index.tsx).
  wallet: { route: "(home)", get label() { return i18n.t("pay.mini.title"); }, icon: "wallet" },
  buy: { route: "buy", get label() { return i18n.t("app.label.buy"); }, icon: "circle-percent" },
  home: { route: "(home)", get label() { return i18n.t("app.label.home"); }, icon: "mark" },
  search: { route: "search", get label() { return i18n.t("app.label.search"); }, icon: "search" },
  pay: { route: "pay", get label() { return i18n.t("app.label.pay"); }, icon: "qr" },
  me: { route: "me", get label() { return i18n.t("app.label.me"); }, icon: "user" },
};

const TABS: readonly (ConsumerTabId | CardsTabId)[] = features.discoveryInBar ? CONSUMER_TABS : HIDDEN_DISCOVERY_TABS;
const TONE = features.discoveryInBar ? undefined : "dark";

for (const tab of TABS) {
  if (!CHROME[tab]) {
    throw new Error(
      `tab-bar: "${tab}" is in the bar's list (lib/route-map.ts) with no chrome for it — add it to CHROME in app/(tabs)/_layout.tsx.`,
    );
  }
}

// One bar: the tabs are a member's (MESITA-6842, no guest mode on the phone).
const ITEMS: readonly TabItem[] = TABS.map((tab) => CHROME[tab]);
/** With Payments off (MESITA-7700) neither Buy nor Pay is there; their routes redirect. */
const NO_PAYMENTS: readonly TabItem[] = ITEMS.filter((item) => item.route !== CHROME.buy.route && item.route !== CHROME.pay.route);

/** A tab's own stack, once it is mounted. */
type Inner = { key?: string; index?: number; routes?: readonly { key?: string; name: string; params?: object }[] };
const innerOf = (route: object) => (route as { state?: Inner }).state;

function Bar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const { member } = useGate();
  const { payments } = useCapabilities();
  const items = useMemo(() => (payments ? ITEMS : NO_PAYMENTS), [payments]);
  const avatarUrl = useMyProfile().data?.avatarUrl ?? null;
  const unseen = useMeNews(member).total;
  const t = useT();
  const { openHome, lens } = useActiveLocation();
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
    // HOME ALWAYS OPENS ON NEARBY (Pato, MESITA-6251):
    // from another tab, or from Home's Popular or Social. A tap on Home
    // while on Nearby does nothing.
    const home = features.discoveryInBar && route.name === CHROME.home.route;
    // A TAP OPENS THE TAB'S FIRST PAGE (MESITA-6532, Pato: "when i click me,
    // i get redirected to referrals, not me"): a tab whose stack has pages
    // pushed pops back to its first page, from that tab or another one.
    const inner = innerOf(route);
    const deep = inner?.key !== undefined && (inner.index ?? 0) > 0;
    if (deep) descriptors[route.key]?.navigation.dispatch({ type: "POP_TO_TOP", target: inner.key });
    if (isFocused && !deep && !(home && lens !== "nearby")) return;
    if (home) openHome();
    if (!isFocused) navigateToTab(route.key);
  };
  return (
    <TabBarBoundary
      tone={TONE}
      items={items}
      onError={(error) => report(error, { name: "tab-bar" })}
      onPick={(name) => {
        const route = state.routes.find((r) => r.name === name);
        if (route) navigateToTab(route.key);
      }}
    >
      <TabBar
        tone={TONE}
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
  // The live bid's row and every Bid choice inside Buy Credits wait on this
  // read: start it with the app (MESITA-7643, MESITA-7775).
  useWarmBids();
  return (
    <Tabs
      backBehavior="firstRoute"
      tabBar={(props) => <Bar {...props} />}
      screenOptions={{ headerShown: false, animation: "none" }}
    >
      <Tabs.Screen name="(home)" />
      <Tabs.Screen name="search" />
      <Tabs.Screen name="buy" />
      <Tabs.Screen name="pay" />
      <Tabs.Screen name="me" />
    </Tabs>
  );
}
