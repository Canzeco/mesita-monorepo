import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, pressedStyle, space } from "@/theme";

/** A PAGE'S OWN TABS, one look (Pato, MESITA-7141, MESITA-7142): equal widths,
 *  the icon over its word, a line under the lit one. Tickets and Referrals.
 *
 *    <PageTabs tabs={[{ id: "gifts", label: "Gifts", icon: "gift" }]} on={tab} onPick={setTab} />
 */
export function PageTabs<T extends string>({ tabs, on, onPick }: { tabs: readonly { id: T; label: string; icon: IconName }[]; on: T; onPick: (id: T) => void }) {
  return (
    <View style={styles.tabs} accessibilityRole="tablist">
      {tabs.map((tab) => {
        const lit = tab.id === on;
        return (
          <Pressable key={tab.id} accessibilityRole="tab" accessibilityState={{ selected: lit }} onPress={() => onPick(tab.id)} style={({ pressed }) => [styles.tab, lit && styles.lit, pressed && pressedStyle]}>
            <Icon name={tab.icon} size={18} strokeWidth={2.25} color={lit ? colors.ink : colors.muted} />
            <Text role="label" tone={lit ? "ink" : "muted"} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: "row", paddingHorizontal: space.lg, backgroundColor: colors.paper, borderBottomWidth: 1, borderBottomColor: colors.border },
  tab: { flex: 1, minHeight: 60, alignItems: "center", justifyContent: "center", gap: space.xs, borderBottomWidth: 2, borderBottomColor: "transparent" },
  lit: { borderBottomColor: colors.ink },
});
