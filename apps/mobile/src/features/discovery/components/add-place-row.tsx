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

/** The black card that closes each Home batch (MESITA-6300). Referrals is
 *  one tap, as tall as a place card (2:1). Add a place (MESITA-6349, Pato's
 *  pick of design A) speaks to whoever runs a place and offers both doors:
 *  "Add a place" (the Add screen, with its price once adding is paid,
 *  MESITA-6469) and "Upgrade your place" (find it, then claim first), so it
 *  grows past 2:1 to hold two full-width buttons. */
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
  const addLabel = addPrice ? t("home.addPlace.ctaPrice", { price: addPrice }) : t("home.addPlace.cta");
  if (kind === "add") {
    return (
      <View style={[styles.promo, styles.promoAdd]} testID="home-add-place">
        <View style={styles.words}>
          <Text style={styles.title}>{t("home.addPlace.title")}</Text>
          <Text style={styles.sub}>{t("home.addPlace.line")}</Text>
        </View>
        <View style={styles.buttons}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={addLabel}
            onPress={onPress}
            testID="home-add-place-add"
          >
            {({ pressed }) => (
              <View style={[styles.wide, styles.wideSolid, pressed && styles.pressed]}>
                <Icon strokeWidth={2.2} name="plus" size={18} color={colors.ink} />
                <Text role="label">{addLabel}</Text>
              </View>
            )}
          </Pressable>
          {onUpgrade ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("home.addPlace.upgrade")}
              onPress={onUpgrade}
              testID="home-add-place-upgrade"
            >
              {({ pressed }) => (
                <View style={[styles.wide, styles.wideOutline, pressed && styles.pressed]}>
                  <Icon strokeWidth={2.2} name="arrow-up" size={18} color={colors.onInk} />
                  <Text role="label" tone="onInk">
                    {t("home.addPlace.upgrade")}
                  </Text>
                </View>
              )}
            </Pressable>
          ) : null}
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
  // The Add card sizes to its words and two buttons, not to 2:1.
  promoAdd: { aspectRatio: undefined, justifyContent: "flex-start", gap: 20 },
  words: { gap: 4 },
  buttons: { gap: 10 },
  wide: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: radius.full,
  },
  wideSolid: { backgroundColor: colors.paper },
  wideOutline: { borderWidth: 1, borderColor: colors.onInkLine },
  title: { ...text.lg, fontWeight: weight.semibold, color: colors.paper },
  sub: { ...text.sm, color: colors.paper, opacity: 0.7 },
});
