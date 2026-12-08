import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, radius, text, weight } from "@/theme";
import { useT } from "@/lib/i18n/useT";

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

/** Which card closes a Home batch (MESITA-6300): Add a place, then
 *  Referrals, then Add a place again, so two in a row never match. */
export type HomePromo = "add" | "referrals";

/** The promo for the batch at `ordinal` (0 = the first batch). */
export function promoFor(ordinal: number): HomePromo {
  return ordinal % 2 === 0 ? "add" : "referrals";
}

/** The black card that closes each Home batch (MESITA-6300, Pato
 *  2026-12-07: "make the black box the height of the place"): as tall as a
 *  place card, a square photo beside an info half, so 2:1. */
export function HomePromoCard({
  kind,
  onPress,
}: {
  kind: HomePromo;
  onPress: () => void;
}) {
  const t = useT();
  const add = kind === "add";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={add ? "Add a place to Mesita" : "Open Referrals"}
      onPress={onPress}
      style={styles.promo}
      testID={add ? "home-add-place" : "home-referrals"}
    >
      {({ pressed }) => (
        <>
          <View style={styles.words}>
            <Text style={styles.title} numberOfLines={2}>
              {add ? t("home.addPlace.notYet") : t("home.referrals.title")}
            </Text>
            <Text style={styles.sub} numberOfLines={3}>
              {add ? t("home.addPlace.manage") : t("home.referrals.line")}
            </Text>
          </View>
          <View style={[styles.cta, styles.ctaStart, pressed && styles.pressed]}>
            <Icon
              strokeWidth={2}
              name={add ? "zap" : "hand-coins"}
              size={16}
              color={colors.ink}
              fill={add}
            />
            <Text role="label">{add ? t("home.addPlace.cta") : t("home.referrals.cta")}</Text>
          </View>
        </>
      )}
    </Pressable>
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
  ctaStart: { alignSelf: "flex-start" },
  pressed: { transform: [{ scale: 0.96 }] },
  // A place card's height: words on top, the pill at the bottom.
  promo: {
    aspectRatio: 2,
    justifyContent: "space-between",
    padding: 20,
    borderRadius: radius["2xl"],
    backgroundColor: colors.ink,
  },
  words: { gap: 4 },
  title: { ...text.lg, fontWeight: weight.semibold, color: colors.paper },
  sub: { ...text.sm, color: colors.paper, opacity: 0.7 },
});
