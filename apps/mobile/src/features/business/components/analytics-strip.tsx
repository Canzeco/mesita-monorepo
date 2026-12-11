import { ScrollView, Pressable, StyleSheet } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, radius, space, weight } from "@/theme";

import { PAYMENTS_LOCKED_TABS, TAB_META, analyticsStrip, type PlaceTab } from "../access/menu";

// ANALYTICS' PILL STRIP (MESITA-6735, the web's AnalyticsTabs from
// MESITA-6731): the old Monitor pages keep their own routes; one menu row,
// Analytics, lights on all of them, and this strip under the top bar moves
// between them. Bids only with its flag. The open page is the ink pill.
// Until payments are on, the money pills wear a lock (MESITA-6729).

export function AnalyticsStrip({
  tab,
  bidsOn,
  locked = false,
  onPick,
}: {
  tab: PlaceTab | null;
  bidsOn: boolean;
  locked?: boolean;
  onPick: (tab: PlaceTab) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel="Analytics"
      style={styles.strip}
      contentContainerStyle={styles.inner}
    >
      {analyticsStrip(bidsOn).map((k) => {
        const on = k === tab;
        const lock = locked && PAYMENTS_LOCKED_TABS.includes(k);
        return (
          <Pressable
            key={k}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={lock ? `${TAB_META[k].label}, locked` : TAB_META[k].label}
            onPress={on ? undefined : () => onPick(k)}
            style={({ pressed }) => [styles.pill, on ? styles.on : styles.off, pressed && !on && styles.pressed]}
          >
            {lock ? <Icon name="lock" size={14} color={on ? colors.onInk : colors.ink} strokeWidth={2.5} /> : null}
            <Text role="label" style={[styles.word, on && styles.onWord]}>
              {TAB_META[k].label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  strip: { flexGrow: 0, backgroundColor: colors.page },
  inner: { gap: 6, paddingHorizontal: space.lg, paddingTop: space.md },
  pill: { height: 36, flexDirection: "row", alignItems: "center", gap: 6, justifyContent: "center", paddingHorizontal: space.lg, borderRadius: radius.full },
  on: { backgroundColor: colors.ink },
  off: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  pressed: { backgroundColor: colors.fill },
  word: { fontWeight: weight.semibold },
  onWord: { color: colors.onInk },
});
