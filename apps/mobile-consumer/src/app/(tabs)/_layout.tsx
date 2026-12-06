import { Tabs, type BottomTabBarProps } from "expo-router/js-tabs";

import { TabBar, TabBarBoundary, type TabItem } from "@/components/tab-bar";
import { useGate, useMyProfile } from "@/features/auth";
import { useActiveLocation } from "@/features/discovery";
import { useUnseenCount } from "@/features/notifications";
import { CONSUMER_TABS, type ConsumerTabId } from "@/generated/route-map";
import { useT } from "@/lib/i18n/useT";
import { report } from "@/lib/report";

export { RouteError as ErrorBoundary } from "@/features/auth";

// THE DRAWN BAR (Pato, 2026-11-28, MESITA-5102): JavaScript tabs with
// Mesita's own bar, not the system's glass one. CONSUMER_TABS (generated,
// sync-brand-mobile.ts, MESITA-5109, from routes/map.ts's
// ConsumerTab) is the web bar's own tab list, in order — Home · Search ·
// Pay · Bookings · Me. The chrome below (the expo-router segment name, the
// label, the icon) has no web equivalent and stays hand-set; CHROME's keys
// are checked against CONSUMER_TABS below, so a tab the web adds, drops or
// reorders fails loudly here instead of silently drifting the two bars
// apart.
const CHROME: Record<ConsumerTabId, TabItem> = {
  home: { route: "(home)", label: "Home", icon: "mark" },
  search: { route: "search", label: "Search", icon: "search" },
  pay: { route: "pay", label: "Pay", icon: "qr" },
  bookings: { route: "bookings", label: "Bookings", icon: "calendar-check" },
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
const ANONYMOUS: readonly TabItem[] = [MEMBER[0], MEMBER[1], { route: "me", label: "Sign", icon: "user" }];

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

function Bar({ state, emitter, navigateToTab }: BottomTabBarProps) {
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
    if (isFocused && !(home && lens !== "nearby")) return;
    if (home) openHome();
    navigateToTab(route.key);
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
      <Tabs.Screen name="bookings" />
      <Tabs.Screen name="me" />
    </Tabs>
  );
}
