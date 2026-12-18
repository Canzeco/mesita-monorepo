import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { businessColors as colors, pressedStyle, radius, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

/** A filtered Monitor list (web-business FilterBanner): the sentence and
 *  "Show all ✕", which drops the filter. */
export function FilterBanner({ sentence, onClear }: { sentence: string; onClear: () => void }) {
  const t = useT();
  return (
    <View style={styles.strip}>
      <Text role="small" style={styles.sentence} numberOfLines={2}>
        {sentence}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t("app.label.showAll")} onPress={onClear} style={({ pressed }) => [styles.pill, pressed && pressedStyle]}>
        <Text role="label" tone="onBusiness">
          {t("app.label.showAll")}
        </Text>
        <Icon name="x" size={14} color={colors.onBusiness} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: colors.fillSoft, paddingHorizontal: 20, paddingVertical: space.md },
  sentence: { flex: 1 },
  pill: { height: 44, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: space.lg, borderRadius: radius.full, backgroundColor: colors.business },
});
