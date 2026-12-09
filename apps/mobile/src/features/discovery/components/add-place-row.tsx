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

/** The one banner that closes each Home batch (MESITA-6533, Pato: "only one
 *  banner for both to add place and for referrals"): two tiles side by side,
 *  together a place card's height. Ink "Your place" opens Find your place,
 *  where a guest finds their place to upgrade it or, not found, adds it
 *  (MESITA-6469); pink "Earn 50%" opens Me › Referrals. */
export function HomeBanner({ onPlace, onReferrals }: { onPlace: () => void; onReferrals: () => void }) {
  const t = useT();
  return (
    <View testID="home-banner">
      <PlaceCardHeight />
      <View style={styles.tiles}>
        <Tile
          testID="home-banner-place"
          style={styles.tileInk}
          eyebrow={t("home.banner.placeEyebrow")}
          title={t("home.banner.placeTitle")}
          line={t("home.banner.placeLine")}
          icon="store"
          onPress={onPlace}
        />
        <Tile
          testID="home-banner-referrals"
          style={styles.tilePink}
          eyebrow={t("home.banner.refEyebrow")}
          title={t("home.banner.refTitle")}
          line={t("home.banner.refLine")}
          icon="arrow-right"
          onPress={onReferrals}
        />
      </View>
    </View>
  );
}

function Tile(props: {
  testID: string;
  style: object;
  eyebrow: string;
  title: string;
  line: string;
  icon: "store" | "arrow-right";
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${props.title}. ${props.line}`}
      onPress={props.onPress}
      style={({ pressed }) => [styles.tile, props.style, pressed && styles.pressed]}
      testID={props.testID}
    >
      <View style={styles.words}>
        <Text style={styles.eyebrow} numberOfLines={2}>
          {props.eyebrow}
        </Text>
        <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit>
          {props.title}
        </Text>
        <Text style={styles.sub} numberOfLines={3}>
          {props.line}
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
  tiles: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, flexDirection: "row", gap: 8 },
  tile: { flex: 1, justifyContent: "space-between", padding: 16, borderRadius: radius["2xl"] },
  tileInk: { backgroundColor: colors.ink },
  tilePink: { backgroundColor: colors.meReferrals },
  words: { gap: 2 },
  eyebrow: { ...text.sm, fontWeight: weight.semibold, color: colors.paper, opacity: 0.75 },
  title: { ...text["2xl"], fontWeight: weight.bold, color: colors.paper },
  sub: { ...text.sm, marginTop: 2, color: colors.paper, opacity: 0.8 },
  round: {
    alignSelf: "flex-end",
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.paper,
  },
});
