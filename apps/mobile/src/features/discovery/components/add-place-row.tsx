import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, radius, text, weight } from "@/theme";
import { useT } from "@/lib/i18n/useT";

import { AddCard } from "./search-card";

/** The slim black row in Search's results panel (MESITA-5257). It always
 *  opens the app's own Add screen (MESITA-5885). */
export function AddPlaceRow({ onPress }: { onPress: () => void }) {
  const t = useT();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Add a place to Mesita"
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
            <Icon strokeWidth={2} name="zap" size={16} color={colors.ink} fill />
            <Text role="label">{t("home.addPlace.cta")}</Text>
          </View>
        </>
      )}
    </Pressable>
  );
}

/** A place card's height without its contents: the photo square beside an
 *  info box that spends 8 + 8 of padding and 1 of border (place-card.tsx),
 *  so the banner matches the card above it to the point (MESITA-6532). */
function PlaceCardHeight() {
  return (
    <View style={styles.sizer} pointerEvents="none">
      <View style={styles.sizerHalf}>
        <View style={styles.sizerSquare} />
      </View>
      <View style={[styles.sizerHalf, styles.sizerInfo]} />
    </View>
  );
}

/** The one banner that closes each Home batch (MESITA-6533): Search's Add
 *  card at a place card's height (Pato, 2026-12-14, MESITA-6956: "just like
 *  this, but use word add"), "Add a new place to Mesita" and Add a place.
 *  The Earn 50% referrals tile is gone from Home; Me › Referrals stays. */
export function HomeBanner({ onPlace }: { onPlace: () => void }) {
  return (
    <View testID="home-banner">
      <PlaceCardHeight />
      <View style={StyleSheet.absoluteFill}>
        <AddCard empty={false} filterLabel={null} onAdd={onPlace} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // The web's h-14 rounded-2xl bg-foreground pl-5 pr-2.5.
  add: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingLeft: 20,
    paddingRight: 10,
    borderRadius: radius["2xl"],
    backgroundColor: colors.ink,
  },
  line: {
    ...text.sm,
    flexShrink: 1,
    fontWeight: weight.semibold,
    color: colors.paper,
  },
  cta: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    borderRadius: radius.full,
    backgroundColor: colors.paper,
  },
  pressed: { transform: [{ scale: 0.97 }] },
  sizer: { flexDirection: "row", opacity: 0 },
  sizerHalf: { flex: 1 },
  sizerSquare: { width: "100%", aspectRatio: 1 },
  sizerInfo: { paddingHorizontal: 8, borderRightWidth: 1 },
});
