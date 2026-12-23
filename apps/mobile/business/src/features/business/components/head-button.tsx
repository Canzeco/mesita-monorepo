import { Pressable, StyleSheet } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { businessColors as colors, pressedStyle, radius, space } from "@/theme";

/** A button in a page's header band (the web's HEADER_BUTTON_CLASS,
 *  MESITA-7763): the sub-page bar's own grey, and its chip's height and
 *  corner. The band's controls share the row, edge to edge with the bar. */
export function HeadButton({ icon, label, onPress, busy = false, spoken }: { icon: IconName; label: string; onPress: () => void; busy?: boolean; /** The spoken name, when the word alone is not enough. */ spoken?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken ?? label}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [headStyles.control, headStyles.share, pressed && pressedStyle, busy && headStyles.busy]}
    >
      <Icon name={icon} size={18} color={colors.onInk} />
      <Text role="label" numberOfLines={1} style={headStyles.word}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The shape alone, for the period and Premier's date. */
export const headStyles = StyleSheet.create({
  control: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, paddingHorizontal: space.lg, borderRadius: radius.md, backgroundColor: colors.subPageTrack },
  share: { flexGrow: 1 },
  word: { flexShrink: 1, color: colors.onInk },
  busy: { opacity: 0.5 },
});
