import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

// THE DARK HEADER (Pato, 2026-12-26: "like apple wallet here. no top menu.
// just some header that says Mesita"; then "better header more contrast"): a
// dark band from the top of the phone, the wordmark at its left. In Mesita
// Wallet each of the bar's four pages wears it, and none names itself there:
// the bar says which page it is (MESITA-8094). The wordmark opens the Wallet
// from another page. On Wallet, Buy and Pay its right holds a credit
// card and the word Method, white on the band with no box round them (Pato,
// 2026-12-30: the maroon chip matched nothing else, MESITA-8203), which opens Payment methods; Me has none. In
// Mesita, Pay, Wallet and the Buy Credits list wear it (MESITA-8099,
// MESITA-8174), and the list has a round Back before it.

export function DarkHeader({ home = false, cards = "/", onBack, onMethod }: {
  /** The guest's cards themselves: the wordmark leads nowhere. */
  home?: boolean;
  /** Where the wordmark leads, the guest's cards (CARDS_PATH). */
  cards?: "/" | "/wallet";
  /** A page over the cards: a round Back before the wordmark. */
  onBack?: () => void;
  /** Opens Payment methods: Method, at the right. Left out, nothing there. */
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
          accessibilityLabel={home ? "Mesita" : t("pay.wallet.title")}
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
          <Pressable accessibilityRole="button" accessibilityLabel={t("pay.method.title")} hitSlop={space.sm} onPress={onMethod} style={({ pressed }) => [styles.method, pressed && pressedStyle]}>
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
  // No box of its own: white like the wordmark, its edge on the page's edge.
  method: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.xs },
  back: { width: 44, height: 44, borderRadius: radius.full, backgroundColor: colors.subPageTrack, alignItems: "center", justifyContent: "center" },
  // Pushes Method to the right; the tap is the word's own width.
  word: { marginRight: "auto" },
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg },
});
