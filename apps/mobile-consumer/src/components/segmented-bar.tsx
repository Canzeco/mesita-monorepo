import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, radius } from "@/theme";

/** A pill-segmented tab bar (the web's TopMenu/BookingsBar pattern): a
 *  bordered row of equal pills, the chosen one filled ink. Shared by
 *  Bookings and Tickets so the two screens one tab apart read the same. */
export function SegmentedBar<K extends string>({
  segments,
  value,
  onPick,
}: {
  segments: readonly { key: K; label: string; icon?: IconName }[];
  value: K | null;
  onPick: (key: K) => void;
}) {
  return (
    <View style={styles.bar} accessibilityRole="tablist">
      {segments.map((s) => {
        const on = value === s.key;
        return (
          <Pressable
            key={s.key}
            accessibilityRole="tab"
            accessibilityLabel={s.label}
            accessibilityState={{ selected: on }}
            onPress={() => onPick(s.key)}
            style={({ pressed }) => [styles.segment, on ? styles.on : styles.off, pressed && styles.pressed]}
          >
            {s.icon ? <Icon name={s.icon} size={18} strokeWidth={2.25} color={on ? colors.onInk : colors.muted} /> : null}
            <Text role="label" tone={on ? "onInk" : "muted"} numberOfLines={1} style={styles.label}>
              {s.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", gap: 8, padding: 8, backgroundColor: colors.paper, borderBottomWidth: 1, borderColor: colors.border },
  segment: {
    flex: 1,
    height: 36,
    flexDirection: "row",
    gap: 6,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: radius.xl,
  },
  on: { backgroundColor: colors.ink, borderColor: colors.ink },
  off: { backgroundColor: colors.paper, borderColor: colors.border },
  label: { flexShrink: 1 },
  pressed: { transform: [{ scale: 0.97 }] },
});
