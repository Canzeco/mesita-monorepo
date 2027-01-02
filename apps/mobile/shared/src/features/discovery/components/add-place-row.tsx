import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, radius, space, text, weight } from "@/theme";
import { useT } from "@/lib/i18n/useT";

import { CARD_HEIGHT } from "./place-card";
import { AddCard } from "./search-card";

/** The slim row in Search's results panel (MESITA-5257): the map's
 *  see-through white with the black button every Add a place wears (Pato,
 *  MESITA-7137). It always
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

/** The one banner that closes each Home batch (MESITA-6533): Search's Add
 *  card (Pato, 2026-12-14, MESITA-6956: "just like this, but use word add")
 *  at HALF a place card's height (MESITA-6959), compact: "Not on Mesita yet?"
 *  beside Add a place (MESITA-6964). Search keeps the full-size card. */
export function HomeBanner({ onPlace }: { onPlace: () => void }) {
  return (
    <View testID="home-banner" style={styles.banner}>
      <AddCard compact empty={false} filterLabel={null} onAdd={onPlace} />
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
  banner: { height: CARD_HEIGHT.list / 2 },
});
