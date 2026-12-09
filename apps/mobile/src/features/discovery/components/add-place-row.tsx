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

/** A place card's height without its contents: the photo square beside an
 *  info box that spends 8 + 8 of padding and 1 of border (place-card.tsx),
 *  so the promo matches the card above it to the point (MESITA-6532). */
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

/** The black card that closes each Home batch (MESITA-6300), always as
 *  tall as a place card (PlaceCardHeight). Referrals is one tap. Add a place (MESITA-6349,
 *  then MESITA-6532, Pato: "cleaner" and "same height of any place item") is a
 *  title, one short line and two half-width pills at the foot: "Add · US$10"
 *  (the Add screen, with its price once adding is paid, MESITA-6469) and
 *  "Upgrade" (find your place, then claim first). */
export function HomePromoCard({
  kind,
  onPress,
  onUpgrade,
  addPrice = null,
}: {
  kind: HomePromo;
  onPress: () => void;
  onUpgrade?: () => void;
  /** "US$10", the server's price; null shows the plain label. */
  addPrice?: string | null;
}) {
  const t = useT();
  const addLabel = addPrice ? t("home.addPlace.addShortPrice", { price: addPrice }) : t("home.addPlace.addShort");
  if (kind === "add") {
    return (
      <View style={styles.promo} testID="home-add-place">
        <PlaceCardHeight />
        <View style={styles.fill}>
        <View style={styles.words}>
          <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit>
            {t("home.addPlace.title")}
          </Text>
          <Text style={styles.sub} numberOfLines={2}>
            {t("home.addPlace.line")}
          </Text>
        </View>
        <View style={styles.buttons}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={addLabel}
            onPress={onPress}
            style={styles.half}
            testID="home-add-place-add"
          >
            {({ pressed }) => (
              <View style={[styles.pill, styles.pillSolid, pressed && styles.pressed]}>
                <Icon strokeWidth={2.2} name="plus" size={16} color={colors.ink} />
                <Text role="label" numberOfLines={1}>{addLabel}</Text>
              </View>
            )}
          </Pressable>
          {onUpgrade ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("home.addPlace.upgrade")}
              onPress={onUpgrade}
              style={styles.half}
              testID="home-add-place-upgrade"
            >
              {({ pressed }) => (
                <View style={[styles.pill, styles.pillOutline, pressed && styles.pressed]}>
                  <Icon strokeWidth={2.2} name="arrow-up" size={16} color={colors.onInk} />
                  <Text role="label" tone="onInk" numberOfLines={1}>
                    {t("home.addPlace.upgradeShort")}
                  </Text>
                </View>
              )}
            </Pressable>
          ) : null}
        </View>
        </View>
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open Referrals"
      onPress={onPress}
      style={styles.promo}
      testID="home-referrals"
    >
      {({ pressed }) => (
        <>
          <PlaceCardHeight />
          <View style={styles.fill}>
          <View style={styles.words}>
            <Text style={styles.title} numberOfLines={2}>
              {t("home.referrals.title")}
            </Text>
            <Text style={styles.sub} numberOfLines={3}>
              {t("home.referrals.line")}
            </Text>
          </View>
          <View style={[styles.cta, styles.ctaStart, pressed && styles.pressed]}>
            <Icon strokeWidth={2} name="hand-coins" size={16} color={colors.ink} />
            <Text role="label">{t("home.referrals.cta")}</Text>
          </View>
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
  promo: { borderRadius: radius["2xl"], backgroundColor: colors.ink },
  fill: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, justifyContent: "space-between", padding: 20 },
  sizer: { flexDirection: "row", opacity: 0 },
  sizerHalf: { flex: 1 },
  sizerSquare: { width: "100%", aspectRatio: 1 },
  sizerInfo: { paddingHorizontal: 8, borderRightWidth: 1 },
  words: { gap: 4 },
  buttons: { flexDirection: "row", gap: 10 },
  half: { flex: 1 },
  pill: {
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: radius.full,
  },
  pillSolid: { backgroundColor: colors.paper },
  pillOutline: { borderWidth: 1, borderColor: colors.onInkLine },
  title: { ...text.lg, fontWeight: weight.semibold, color: colors.paper },
  sub: { ...text.sm, color: colors.paper, opacity: 0.7 },
});
