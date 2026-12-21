import { Pressable, StyleSheet } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedOpacity, space } from "@/theme";

/** THE GREEN TIP (Pato, MESITA-7157): buying credits first earns a bonus, and
 *  the strip opens the Buy Credits list. Edge to edge, under the header and
 *  over the search (MESITA-7233), on Pay Bill and on Gift Credits
 *  (MESITA-7242). On Buy Credits itself it only says so: no onPress, no
 *  chevron (Pato, MESITA-7266). */
export function BuyTip({ line, onPress }: { line: string; onPress?: () => void }) {
  const t = useT();
  return (
    <Pressable accessibilityRole={onPress ? "button" : "text"} disabled={!onPress} onPress={onPress} testID="buy-tip" style={({ pressed }) => [styles.tip, pressed && styles.pressed]}>
      <Icon strokeWidth={2.25} name="percent" size={20} color={colors.onPrepay} />
      <Text role="small" tone="onPrepay" style={styles.line}>
        <Text role="paySmall" tone="onPrepay">{t("pay.pick.tipWord")}</Text> {line}
      </Text>
      {onPress ? <Icon strokeWidth={2.25} name="chevron-right" size={18} color={colors.onPrepay} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tip: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm, backgroundColor: colors.prepay },
  // It fades when pressed: a shrink would pull it off the edges.
  pressed: { opacity: pressedOpacity },
  line: { flex: 1 },
});
