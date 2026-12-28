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
// Mesita's Pay page and its two lists wear it too (MESITA-8099): there the
// wordmark opens Pay, and a list has a round Back before it.

export function MiniHeader({ home = false, cards = "/", onBack, onMethod }: {
  /** The guest's cards themselves: the wordmark leads nowhere. */
  home?: boolean;
  /** Where the wordmark leads, the guest's cards: Mini's Wallet, or Mesita's Pay. */
  cards?: "/" | "/pay";
  /** A page over the cards: a round Back before the wordmark. */
  onBack?: () => void;
  /** Opens Payment methods: the Method chip at the right. Left out, no chip. */
  onMethod?: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.band, { paddingTop: insets.top }]}>
      <View style={styles.row}>
        {onBack ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("app.label.back")} hitSlop={space.sm} onPress={onBack} style={({ pressed }) => [styles.back, pressed && pressedStyle]}>
            <Icon name="chevron-left" size={22} strokeWidth={2} color={colors.onInk} />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole={home ? "header" : "link"}
          accessibilityLabel={home ? "Mesita" : t(cards === "/pay" ? "app.label.pay" : "pay.mini.title")}
          disabled={home}
          hitSlop={space.sm}
          onPress={() => router.navigate(cards)}
          style={({ pressed }) => [styles.word, pressed && pressedStyle]}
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
  back: { width: 44, height: 44, borderRadius: radius.full, backgroundColor: colors.subPageTrack, alignItems: "center", justifyContent: "center" },
  // Pushes the chip to the right; the tap is the word's own width.
  word: { marginRight: "auto" },
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg },
});
