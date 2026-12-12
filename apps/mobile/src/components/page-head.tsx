import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, pressedStyle, space } from "@/theme";

/** A page's name on the grey ground (the Pay canvas, MESITA-6779): a round
 *  white Back, then the title at its right. No band and no hairline. The
 *  screen that draws it pads the status bar above it and is listed in
 *  lint/check-top-band.mjs. */
export function PageHead({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <View style={styles.head}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={({ pressed }) => [styles.back, pressed && pressedStyle]}>
        <Icon name="chevron-left" size={20} strokeWidth={2.25} />
      </Pressable>
      <Text role="payTitle" numberOfLines={1} accessibilityRole="header" style={styles.title}>{title}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.sm },
  back: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  title: { flex: 1 },
});
