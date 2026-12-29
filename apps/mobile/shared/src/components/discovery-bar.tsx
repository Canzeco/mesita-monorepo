import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { PageTabs } from "@/components/page-tabs";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle } from "@/theme";

type DiscoveryPage = "home" | "search";

/** DISCOVERY'S OWN BAR (MESITA-8122): Back to Me, then Home and Search. It
 *  stands over the two pages while they are not tabs of the bottom bar, and
 *  pads the status bar for them. */
export function DiscoveryBar({ on, onPick, onBack }: { on: DiscoveryPage; onPick: (page: DiscoveryPage) => void; onBack: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.band, { paddingTop: insets.top }]}>
      <Pressable testID="discovery-back" accessibilityRole="button" accessibilityLabel={`${t("app.label.back")}, ${t("app.label.me")}`} onPress={onBack} style={({ pressed }) => [styles.back, pressed && pressedStyle]}>
        <Icon name="chevron-left" size={24} strokeWidth={2} />
      </Pressable>
      <View style={styles.tabs}>
        <PageTabs
          label="Discovery"
          on={on}
          onPick={onPick}
          tabs={[
            { id: "home", label: t("app.label.home"), icon: "mark" },
            { id: "search", label: t("app.label.search"), icon: "search" },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  band: { flexDirection: "row", alignItems: "center", backgroundColor: colors.paper },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  tabs: { flex: 1 },
});
