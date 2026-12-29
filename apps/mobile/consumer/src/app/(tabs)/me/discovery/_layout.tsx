import { Tabs, type BottomTabBarProps } from "expo-router/js-tabs";
import { useRouter } from "expo-router";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";

import { DiscoveryBar } from "@/components/discovery-bar";
import { useActiveLocation } from "@/features/discovery";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** DISCOVERY, HIDDEN IN ME (Pato, 2026-12-28, MESITA-8122: "don't remove
 *  Discovery from app. Simply hide it"; docs/mobile-app/mobile-discovery.md):
 *  Home and Search, whole, under one bar with Back to Me. Me's Discovery
 *  button opens it, and an old link to Home or Search. */
export default function DiscoveryLayout() {
  const insets = useSafeAreaInsets();
  return (
    // The bar pads the status bar, so the two pages under it do not.
    <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
      <Tabs
        // Back leaves Discovery from either page.
        backBehavior="none"
        screenOptions={{ headerShown: false, animation: "none", tabBarPosition: "top" }}
        tabBar={(props) => (
          <SafeAreaInsetsContext.Provider value={insets}>
            <Bar {...props} />
          </SafeAreaInsetsContext.Provider>
        )}
      >
        <Tabs.Screen name="index" />
        <Tabs.Screen name="search" />
      </Tabs>
    </SafeAreaInsetsContext.Provider>
  );
}

function Bar({ state, navigateToTab }: BottomTabBarProps) {
  const router = useRouter();
  const { openHome } = useActiveLocation();
  return (
    <DiscoveryBar
      on={state.routes[state.index].name === "search" ? "search" : "home"}
      onBack={() => router.dismissTo("/me")}
      onPick={(page) => {
        // Home always opens on Nearby (MESITA-6251), a second tap too.
        if (page === "home") openHome();
        const route = state.routes.find((r) => r.name === (page === "home" ? "index" : "search"));
        if (route) navigateToTab(route.key);
      }}
    />
  );
}
