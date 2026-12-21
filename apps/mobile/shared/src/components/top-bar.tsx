import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { businessColors as colors, pressedStyle, radius, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

/** The Business side's top bar (the web's PhoneTop, MESITA-6327, 6782), on
 *  the system's NavBar (MESITA-7513): a 44pt bar on paper with a hairline
 *  under it, the menu button left, the place's name centred in the 17pt
 *  headline, and the place's 36pt photo right, which opens Places.
 *  The button wears a wine dot for live bids or a row's news. */
export function TopBar({
  title,
  photo,
  placeLabel,
  news,
  onMenu,
  onPlace,
}: {
  title: string;
  photo: string | null;
  /** "<name>, switch place", or "Places". */
  placeLabel: string;
  /** Live bids, Connect Stripe or a credit decision, or null. */
  news: string | null;
  onMenu: () => void;
  onPlace: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.band, { paddingTop: insets.top }]}>
      <View style={styles.row}>
        <View style={styles.side}>
          <Pressable
            testID="menu-button"
            accessibilityRole="button"
            accessibilityLabel={news ? t("app.label.openMenu", { news }) : t("app.label.openMenu2")}
            onPress={onMenu}
            style={({ pressed }) => [styles.menu, pressed && pressedStyle]}
          >
            <Icon name="menu" size={24} strokeWidth={2} />
            {news ? <View style={styles.dot} /> : null}
          </Pressable>
        </View>
        <Text role="heading" numberOfLines={1} style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        <View style={[styles.side, styles.end]}>
          <Pressable accessibilityRole="button" accessibilityLabel={placeLabel} onPress={onPlace} hitSlop={8} style={({ pressed }) => pressed && pressedStyle}>
            <PlacePhoto photo={photo} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/** A place's 36pt photo, or the storefront on grey. */
export function PlacePhoto({ photo, size = 36 }: { photo: string | null; size?: number }) {
  if (photo) return <Image source={{ uri: photo }} style={[styles.photo, { width: size, height: size }]} contentFit="cover" />;
  return (
    <View style={[styles.photo, styles.empty, { width: size, height: size }]}>
      <Icon name="store" size={18} color={colors.muted} />
    </View>
  );
}

const styles = StyleSheet.create({
  // .nb: paper, a hairline under it
  band: { backgroundColor: colors.paper, borderBottomWidth: 1, borderBottomColor: colors.hairline },
  // .bar: 44 high, grid 1fr auto 1fr, padding 0 sm
  row: { height: 44, flexDirection: "row", alignItems: "center", paddingHorizontal: space.sm },
  side: { flex: 1, flexDirection: "row", alignItems: "center" },
  end: { justifyContent: "flex-end" },
  menu: { width: 44, height: 44, borderRadius: radius.lg, alignItems: "center", justifyContent: "center" },
  dot: { position: "absolute", top: 8, right: 6, width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: colors.paper, backgroundColor: colors.wine },
  // .bar b: 17pt semibold, centred, one line
  title: { textAlign: "center", flexShrink: 1, maxWidth: "60%" },
  photo: { borderRadius: radius.sm, overflow: "hidden" },
  empty: { backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
});
