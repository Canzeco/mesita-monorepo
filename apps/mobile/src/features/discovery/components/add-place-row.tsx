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

/** The one banner that closes each Home batch (MESITA-6533), one black box
 *  since MESITA-6714 (Pato: "both advices inside the same black box", no
 *  pink): a place card's height, two rows split by a hairline. "Add your
 *  place" opens Add a place; "Earn 50%" opens Me › Referrals. */
export function HomeBanner({ onPlace, onReferrals }: { onPlace: () => void; onReferrals: () => void }) {
  const t = useT();
  return (
    <View testID="home-banner">
      <PlaceCardHeight />
      <View style={styles.box}>
        <Row
          testID="home-banner-place"
          eyebrow={t("home.banner.placeEyebrow")}
          title={t("home.banner.placeTitle")}
          icon="store"
          onPress={onPlace}
        />
        <View style={styles.hairline} />
        <Row
          testID="home-banner-referrals"
          eyebrow={t("home.banner.refLine")}
          title={t("home.banner.refTitle")}
          icon="arrow-right"
          onPress={onReferrals}
        />
      </View>
    </View>
  );
}

function Row(props: { testID: string; eyebrow: string; title: string; icon: "store" | "arrow-right"; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${props.title}. ${props.eyebrow}`}
      onPress={props.onPress}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      testID={props.testID}
    >
      <View style={styles.words}>
        <Text style={styles.eyebrow} numberOfLines={1}>
          {props.eyebrow}
        </Text>
        <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit>
          {props.title}
        </Text>
      </View>
      <View style={styles.round}>
        <Icon strokeWidth={2} name={props.icon} size={18} color={colors.ink} />
      </View>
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
  pressed: { transform: [{ scale: 0.97 }] },
  sizer: { flexDirection: "row", opacity: 0 },
  sizerHalf: { flex: 1 },
  sizerSquare: { width: "100%", aspectRatio: 1 },
  sizerInfo: { paddingHorizontal: 8, borderRightWidth: 1 },
  box: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, overflow: "hidden", borderRadius: radius["2xl"], backgroundColor: colors.ink },
  row: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16 },
  rowPressed: { backgroundColor: colors.onPhotoFill },
  hairline: { height: StyleSheet.hairlineWidth, marginHorizontal: 16, backgroundColor: colors.onInkLine },
  words: { flex: 1, gap: 2 },
  eyebrow: { ...text.sm, fontWeight: weight.semibold, color: colors.paper, opacity: 0.7 },
  title: { ...text["2xl"], fontWeight: weight.bold, color: colors.paper },
  round: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.paper,
  },
});
