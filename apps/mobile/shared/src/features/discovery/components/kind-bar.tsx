import { Pressable, StyleSheet, View } from "react-native";

import { HEADER_CONTROL, HEADER_HEIGHT } from "@/components/header";
import { Icon, PremierSeal } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, radius, shadow } from "@/theme";

import { KINDS, type Kind } from "../filters";

type Props = {
  chosen: Kind;
  onSelect: (kind: Kind) => void;
  /** Over Search's map: glass chips with a shadow, no band behind them. */
  floating?: boolean;
};

/** All · Premier · Partners, a third of the row each (Pato, MESITA-8271): one
 *  bar for Home and Search, the chosen one ink. */
export function KindBar({ chosen, onSelect, floating = false }: Props) {
  return (
    <View style={[styles.bar, floating ? styles.floating : styles.band]} accessibilityRole="tablist" pointerEvents="box-none" testID="kind-bar">
      {KINDS.map(({ key, label }) => {
        const on = key === chosen;
        return (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: on }}
            onPress={() => onSelect(key)}
            testID={`kind-${key}`}
            style={({ pressed }) => [styles.item, on ? styles.on : floating ? styles.glass : styles.off, pressed && styles.pressed]}
          >
            {key === "all" ? (
              <Icon strokeWidth={2} name="layout-grid" size={16} color={on ? colors.onInk : colors.ink} />
            ) : (
              <View accessible={false} importantForAccessibility="no-hide-descendants">
                <PremierSeal size={18} color={key === "premier" ? colors.premier : colors.good} />
              </View>
            )}
            <Text role="label" tone={on ? "onInk" : "ink"} numberOfLines={1} style={styles.word}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: 8 },
  // Home's white band under the header, a hairline under it.
  band: {
    height: HEADER_HEIGHT,
    paddingHorizontal: 8,
    backgroundColor: colors.paper,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  floating: { paddingHorizontal: 12, paddingVertical: 12 },
  // `flex: 1` on all three: 33% each, whatever the word.
  item: {
    flex: 1,
    minWidth: 0,
    height: HEADER_CONTROL,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 8,
    borderRadius: radius.full,
  },
  on: { backgroundColor: colors.ink },
  off: { backgroundColor: colors.fill },
  glass: { backgroundColor: colors.mapGlass, boxShadow: shadow.segment },
  word: { flexShrink: 1 },
  pressed: { transform: [{ scale: 0.97 }] },
});
