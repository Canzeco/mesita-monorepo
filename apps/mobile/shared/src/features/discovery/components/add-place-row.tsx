import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, radius, space, text, weight } from "@/theme";
import { useT } from "@/lib/i18n/useT";

import { AddCard } from "./search-card";

/** The slim row in Search's results panel (MESITA-5257): the map's
 *  see-through white with the black button every Add a place wears (Pato,
 *  MESITA-7137; it was black with a white button). It always
 *  opens the app's own Add screen (MESITA-5885). */
export function AddPlaceRow({ onPress }: { onPress: () => void }) {
  const t = useT();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("home.label.addAPlaceToMesita")}
      onPress={onPress}
      style={styles.add}
      testID="add-place-row"
    >
      {({ pressed }) => (
        <>
          <Text style={styles.line} numberOfLines={1}>
            {t("home.addPlace.notYet")}
          </Text>
          <View style={[styles.cta, pressed && styles.pressed]}>
            <Icon strokeWidth={2} name="zap" size={16} color={colors.onInk} fill />
            <Text role="label" tone="onInk">{t("home.addPlace.cta")}</Text>
          </View>
        </>
      )}
    </Pressable>
  );
}

/** HALF a place card's height without its contents (MESITA-6959, was the
 *  whole card's, MESITA-6532): the card's photo square sits beside an info
 *  box that spends 8 + 8 of padding and 1 of border (place-card.tsx), so a
 *  box half that square's height is half the card to the point. */
function HalfPlaceCardHeight() {
  return (
    <View style={styles.sizer} pointerEvents="none">
      <View style={styles.sizerHalf}>
        <View style={styles.sizerHalfSquare} />
      </View>
      <View style={[styles.sizerHalf, styles.sizerInfo]} />
    </View>
  );
}

/** The one banner that closes each Home batch (MESITA-6533): Search's Add
 *  card (Pato, 2026-12-14, MESITA-6956: "just like this, but use word add")
 *  at HALF a place card's height (MESITA-6959), compact: "Not on Mesita yet?"
 *  beside Add a place (MESITA-6964). Search keeps the full-size card.
 *  The Earn 50% referrals tile is gone from Home; Me › Referrals stays. */
export function HomeBanner({ onPlace }: { onPlace: () => void }) {
  return (
    <View testID="home-banner">
      <HalfPlaceCardHeight />
      <View style={StyleSheet.absoluteFill}>
        <AddCard compact empty={false} filterLabel={null} onAdd={onPlace} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  add: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingLeft: 20,
    paddingRight: space.md,
    borderRadius: radius["2xl"],
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.mapGlass,
  },
  line: {
    ...text.sm,
    flexShrink: 1,
    fontWeight: weight.semibold,
    color: colors.ink,
  },
  cta: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: 16,
    borderRadius: radius.full,
    backgroundColor: colors.ink,
  },
  pressed: { transform: [{ scale: 0.97 }] },
  sizer: { flexDirection: "row", opacity: 0 },
  sizerHalf: { flex: 1 },
  sizerHalfSquare: { width: "100%", aspectRatio: 2 },
  sizerInfo: { paddingHorizontal: 8, borderRightWidth: 1 },
});
