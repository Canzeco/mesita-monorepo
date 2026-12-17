import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { MESITA_LINE, MESITA_LINE_SHOWN } from "@/lib/mesita-line";
import { MESITA_LINE_OPEN } from "@/lib/memo-open";
import { openExternal } from "@/lib/open-external";
import { colors, pressedStyle, radius } from "@/theme";

/** MESITA'S PHONE NUMBER OVER HOME'S CARDS (Pato, 2026-12-16, MESITA-7212):
 *  a tap dials Mesita Line, which books a table for anyone. Flat, like every
 *  card on Home; it scrolls away with the cards. */
export function LineRow() {
  const t = useT();
  // Closed (MESITA-7217): the list opens with its first card.
  if (!MESITA_LINE_OPEN) return null;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${t("home.line.ask")}: ${MESITA_LINE_SHOWN}`}
      onPress={() => void openExternal(`tel:${MESITA_LINE}`)}
      style={({ pressed }) => [styles.row, pressed && pressedStyle]}
      testID="mesita-line"
    >
      <View style={styles.mark}>
        <Icon name="phone" size={16} strokeWidth={2} color={colors.onInk} />
      </View>
      <Text role="label" tone="muted" numberOfLines={1} style={styles.ask}>
        {t("home.line.ask")}
      </Text>
      <Text role="strong" numberOfLines={1}>
        {MESITA_LINE_SHOWN}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 8,
    paddingLeft: 10,
    paddingRight: 16,
    borderRadius: radius["2xl"],
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
  },
  mark: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.ink,
  },
  ask: { flex: 1 },
});
