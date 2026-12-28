import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

// MESITA MINI'S HEADER (Pato, 2026-12-26: "like apple wallet here. no top
// menu. just some header that says Mesita"; then "better header more
// contrast"): a dark band from the top of the phone, the wordmark at its left.
// Every one of Mini's four pages wears it (Pato, 2026-12-27: "todos tienen que
// tener el header de Mesita"), and none names itself there: the bottom bar
// says which page it is (MESITA-8094). The wordmark opens the Wallet from
// another page. On Wallet, Buy and Pay its right holds one chip, a credit
// card and the word Method, which opens Payment methods (Pato: "solo ponle
// method ... y una tarjeta de crédito"); Me keeps that door among its cells.

export function MiniHeader({ home = false, onMethod }: {
  /** The Wallet itself: the wordmark leads nowhere. */
  home?: boolean;
  /** Opens Payment methods: the Method chip at the right. Left out, no chip. */
  onMethod?: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.band, { paddingTop: insets.top }]}>
      <View style={styles.row}>
        <Pressable
          accessibilityRole={home ? "header" : "link"}
          accessibilityLabel={home ? "Mesita" : t("pay.mini.title")}
          disabled={home}
          hitSlop={space.sm}
          onPress={() => router.navigate("/")}
          style={({ pressed }) => pressed && pressedStyle}
        >
          <Text role="wordmark" tone="onInk">
            mesita<Text role="wordmark" tone="brand">.</Text>
          </Text>
        </Pressable>
        {onMethod ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("pay.method.title")} hitSlop={space.sm} onPress={onMethod} style={({ pressed }) => [styles.chip, pressed && pressedStyle]}>
            <Icon name="card" size={16} strokeWidth={2.25} color={colors.onInk} />
            <Text role="label" tone="onInk" maxFontSizeMultiplier={1.3}>{t("pay.method.title")}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  band: { backgroundColor: colors.ink },
  chip: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.onInkWash },
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, paddingHorizontal: space.lg },
});
