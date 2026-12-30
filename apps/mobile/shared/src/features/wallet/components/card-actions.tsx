import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

const SQUARE = {
  buy: { fill: colors.prepay, tone: "onPrepay", soft: "onPrepay" },
  pay: { fill: colors.buttonMain, tone: "onButtonMain", soft: "onButtonMain" },
  gift: { fill: colors.paper, tone: "ink", soft: "muted" },
} as const;

/** ONE OF THE THREE SQUARES UNDER A PLACE'S CARD (MESITA-8095;
 *  Pato, 2026-12-28: "haz el color de Buy Credits verde", Pay Bill pink, Gift
 *  Credits white): its mark in a dark round, its name and one line under it.
 *  `dim`: it is off here, and its line says why; it is dimmed, never removed.
 *  With no `onPress` it does nothing. */
export function Square({ look, icon, name, line, dim = false, onPress }: { look: keyof typeof SQUARE; icon: IconName; name: string; line: string | null; dim?: boolean; onPress?: () => void }) {
  const { fill, tone, soft } = SQUARE[look];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={line ? `${name}. ${line}` : name}
      accessibilityState={{ disabled: dim }}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.square, { backgroundColor: fill }, dim && styles.dim, pressed && pressedStyle]}
    >
      <View style={styles.disc}>
        <Icon name={icon} size={18} strokeWidth={2.25} color={colors.onInk} />
      </View>
      <View style={styles.words}>
        <Text role="chipBold" tone={tone} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.label}>{name}</Text>
        {line ? <Text role="caption" tone={soft} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.label}>{line}</Text> : null}
      </View>
    </Pressable>
  );
}

/** ONE OF THE WALLET'S TWO TILES (MESITA-8203), on the header's dark band: a
 *  Square's colours, wider, its mark and words at the left. */
export function Tile({ look, icon, name, line, onPress }: { look: "buy" | "pay"; icon: IconName; name: string; line: string; onPress: () => void }) {
  const { fill, tone, soft } = SQUARE[look];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name}. ${line}`} onPress={onPress} style={({ pressed }) => [styles.tile, { backgroundColor: fill }, pressed && pressedStyle]}>
      <View style={styles.disc}>
        <Icon name={icon} size={18} strokeWidth={2.25} color={colors.onInk} />
      </View>
      <View style={styles.words}>
        <Text role="heading" tone={tone} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{name}</Text>
        <Text role="caption" tone={soft} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{line}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1, flexBasis: 0, justifyContent: "space-between", gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.panel },
  label: { textAlign: "center" },
  dim: { opacity: disabledOpacity },
  square: { flex: 1, flexBasis: 0, minHeight: 96, alignItems: "center", justifyContent: "center", gap: space.sm, paddingHorizontal: space.xs, borderRadius: radius.panel },
  disc: { width: 36, height: 36, borderRadius: radius.full, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  words: { alignSelf: "stretch" },
});
