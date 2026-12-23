import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { businessColors as colors, pressedStyle, radius, space } from "@/theme";

import { headStyles } from "./head-button";

/** One select drawn as a pill (the web's PillSelect, MESITA-6782): the page
 *  reviews' order is white, and Activity's period, in the page's header, is
 *  `head`: the shape and grey of the header's buttons (MESITA-7763), with a
 *  calendar before its word. Its choices open in a sheet from the bottom. */
export function SelectPill<T extends string>({
  label,
  value,
  options,
  onPick,
  head = false,
  style,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onPick: (value: T) => void;
  head?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const shown = options.find(([k]) => k === value)?.[1] ?? "";
  const ink = head ? colors.onInk : colors.ink;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [head ? [headStyles.control, headStyles.share] : styles.pill, style, pressed && pressedStyle]}
      >
        {head ? <Icon name="calendar" size={18} color={ink} /> : null}
        <Text role="label" numberOfLines={1} style={[head ? headStyles.word : styles.word, { color: ink }]}>
          {shown}
        </Text>
        <Icon name="chevron-down" size={16} color={ink} strokeWidth={2.5} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.scrim}>
          <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
          <View accessibilityViewIsModal accessibilityLabel={label} style={[styles.sheet, { paddingBottom: insets.bottom + space.md }]}>
            <Text role="label" tone="muted" accessibilityRole="header" style={styles.title}>
              {label}
            </Text>
            <ScrollView accessibilityRole="radiogroup">
              {options.map(([k, word]) => {
                const on = k === value;
                return (
                  <Pressable
                    key={k}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    onPress={() => {
                      setOpen(false);
                      if (!on) onPick(k);
                    }}
                    style={({ pressed }) => [styles.option, pressed && styles.pressed]}
                  >
                    <Text role={on ? "strong" : "body"} style={styles.word}>
                      {word}
                    </Text>
                    {on ? <Icon name="check" size={20} color={colors.wine} strokeWidth={2.5} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  pill: { height: 48, flexDirection: "row", alignItems: "center", gap: space.sm, paddingLeft: 20, paddingRight: space.lg, borderRadius: radius.full, borderWidth: 1, backgroundColor: colors.paper, borderColor: colors.border },
  word: { flex: 1, minWidth: 0 },
  scrim: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.menuScrim },
  sheet: { maxHeight: "80%", paddingTop: 20, borderTopLeftRadius: radius["2xl"], borderTopRightRadius: radius["2xl"], backgroundColor: colors.paper },
  title: { paddingHorizontal: 20, paddingBottom: space.sm },
  option: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: 20, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.fillSoft },
});
