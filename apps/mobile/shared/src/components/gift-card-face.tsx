import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";

import { Text } from "@/components/text";
import { colors, radius, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

/** THE PACKED GIFT CARD (the web's GiftCardFace, MESITA-4333/4352/4371): a
 *  wine-red face wrapped in one gold ribbon down its right third and one
 *  across its middle, a gold bow where they cross — not the brand pink box
 *  this once flattened to. The place's photo and name sit above the ribbon,
 *  the amount and "Gift Card" under it. */
export function GiftCardFace({
  name,
  photo,
  amount,
  accessibilityLabel,
}: {
  name: string;
  photo: string | null;
  amount: string;
  accessibilityLabel: string;
}) {
  const t = useT();
  return (
    <View style={styles.card} accessibilityRole="image" accessibilityLabel={accessibilityLabel}>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
        <Defs>
          <LinearGradient id="giftFill" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={colors.giftWineStart} />
            <Stop offset="1" stopColor={colors.giftWineEnd} />
          </LinearGradient>
          <LinearGradient id="giftRibbonV" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.giftRibbonStart} />
            <Stop offset="1" stopColor={colors.giftRibbonEnd} />
          </LinearGradient>
          <LinearGradient id="giftRibbonH" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={colors.giftRibbonStart} />
            <Stop offset="1" stopColor={colors.giftRibbonEnd} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#giftFill)" />
        {/* The ribbon: down the right third, across the middle. */}
        <Rect x="78%" y="0" width={14} height="100%" fill="url(#giftRibbonV)" />
        <Rect x="0" y="46%" width="100%" height={14} transform="translate(0, -7)" fill="url(#giftRibbonH)" />
        <Bow />
      </Svg>
      <View style={styles.top}>
        {photo ? (
          <Image source={{ uri: photo }} style={styles.mark} contentFit="cover" />
        ) : (
          <View style={styles.mark}>
            <Text role="label">{name.trim().charAt(0).toUpperCase() || "?"}</Text>
          </View>
        )}
        <Text role="label" tone="onInk" numberOfLines={2} style={styles.flex}>{name}</Text>
      </View>
      <View>
        <Text role="cover" tone="onInk">{amount}</Text>
        <Text role="tag" tone="onInkSoft">{t("app.label.giftCard")}</Text>
      </View>
    </View>
  );
}

/** The bow where the ribbon crosses, centered on it (the web's Bow). */
function Bow() {
  return (
    <Svg x="78%" y="46%" width={48} height={32} viewBox="0 0 48 32" transform="translate(-24, -16)">
      <Path d="M24 16 C 14 2, 2 4, 4 14 C 6 22, 16 20, 24 16 Z" fill={colors.giftBow} />
      <Path d="M24 16 C 34 2, 46 4, 44 14 C 42 22, 32 20, 24 16 Z" fill={colors.giftBow} />
      <Path d="M22 17 L 16 30 L 20 29 L 24 18 Z" fill={colors.giftBow} />
      <Path d="M26 17 L 32 30 L 28 29 L 24 18 Z" fill={colors.giftBow} />
      <Circle cx="24" cy="16" r="4.5" fill={colors.giftBow} stroke={colors.giftBowStroke} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  card: { alignSelf: "center", width: "80%", aspectRatio: 1.586, borderRadius: radius["2xl"], overflow: "hidden", padding: space.lg, justifyContent: "space-between" },
  top: { flexDirection: "row", alignItems: "center", gap: space.sm },
  flex: { flex: 1 },
  mark: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center", overflow: "hidden" },
});
