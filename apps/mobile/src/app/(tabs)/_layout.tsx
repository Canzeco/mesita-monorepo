import { Tabs, type BottomTabBarProps } from "expo-router/js-tabs";

import { TabBar, TabBarBoundary, type TabItem } from "@/components/tab-bar";
import { useGate, useMyProfile } from "@/features/auth";
import { useActiveLocation } from "@/features/discovery";
import { useUnseenCount } from "@/features/notifications";
import { useT } from "@/lib/i18n/useT";
import { CONSUMER_TABS, type ConsumerTabId } from "@/lib/route-map";
import { report } from "@/lib/report";

export { RouteError as ErrorBoundary } from "@/features/auth";

// THE DRAWN BAR (Pato, 2026-11-28, MESITA-5102): JavaScript tabs with
// Mesita's own bar, not the system's glass one. CONSUMER_TABS
// (lib/route-map.ts, MESITA-5109) is the bar's tab list, in order — Home ·
// Search · Pay · Me (MESITA-6688). The chrome below (the expo-router segment
// name, the label, the icon) is set here; CHROME's keys are checked against
// CONSUMER_TABS below, so a tab added, dropped or reordered in one place
// fails loudly here.
const CHROME: Record<ConsumerTabId, TabItem> = {
  home: { route: "(home)", label: "Home", icon: "mark" },
  search: { route: "search", label: "Search", icon: "search" },
  pay: { route: "pay", label: "Pay", icon: "qr" },
  me: { route: "me", label: "Me", icon: "user" },
};

for (const tab of CONSUMER_TABS) {
  if (!CHROME[tab]) {
    throw new Error(
      `tab-bar: the web added "${tab}" to ConsumerTab (routes/map.ts) with no mobile chrome for it — add it to CHROME in app/(tabs)/_layout.tsx.`,
    );
  }
}

const MEMBER: readonly TabItem[] = CONSUMER_TABS.map((tab) => CHROME[tab]);
// THE SIGNED-OUT BAR (MESITA-6826, Pato 2026-12-13: "in mobile version use
// (create, discover, sign)"): Create (Create a place, the web's Create) ·
// Discover (Home, the Mesita mark) · Sign. The create route is a guest's
// tab only; a member's bar never lists it.
const ANONYMOUS: readonly TabItem[] = [
  { route: "create", label: "Create", icon: "sparkles" },
  { ...CHROME.home, label: "Discover" },
  { route: "me", label: "Sign", icon: "user" },
];

/** Screens inside a tab that own the whole frame, as on the web (its route
 *  map's `bar: false`: /pay/code and /pay/receipt). */
const NO_BAR: Record<string, readonly string[]> = { pay: ["code", "receipt"] };

type Nested = { state?: { index?: number; routes: { name: string }[] } };

function hidesBar(route: { name: string } & Nested): boolean {
  const inner = route.state;
  if (!inner) return false;
  const leaf = inner.routes[inner.index ?? inner.routes.length - 1]?.name;
  return leaf !== undefined && (NO_BAR[route.name] ?? []).includes(leaf);
}

function Bar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const { member } = useGate();
  const avatarUrl = useMyProfile().data?.avatarUrl ?? null;
  const unseen = useUnseenCount(member);
  const t = useT();
  const items = member ? MEMBER : ANONYMOUS;
  const { openHome, lens } = useActiveLocation();
  const focused = state.routes[state.index];
  const press = (route: { key: string; name: string }, isFocused: boolean) => {
    const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
    if (event.defaultPrevented) return;
    // HOME ALWAYS OPENS ON NEARBY (Pato, MESITA-6251, the web's homePath):
    // from another tab, or from Home's Popular or Social. A tap on Home
    // while on Nearby does nothing.
    const home = route.name === CHROME.home.route;
    // A TAP OPENS THE TAB'S FIRST PAGE (MESITA-6532, Pato: "when i click me,
    // i get redirected to referrals, not me"): a tab whose stack has pages
    // pushed pops back to its first page, from that tab or another one.
    const inner = (route as { state?: { key?: string; index?: number } }).state;
    const deep = inner?.key !== undefined && (inner.index ?? 0) > 0;
    if (deep) descriptors[route.key]?.navigation.dispatch({ type: "POP_TO_TOP", target: inner.key });
    if (isFocused && !deep && !(home && lens !== "nearby")) return;
    if (home) openHome();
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
        hidden={hidesBar(focused as typeof focused & Nested)}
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
      <Tabs.Screen name="(home)" />
      <Tabs.Screen name="search" />
      <Tabs.Screen name="pay" />
      <Tabs.Screen name="me" />
      {/* Last, so backBehavior's first route stays Home. */}
      <Tabs.Screen name="create" />
    </Tabs>
  );
}
