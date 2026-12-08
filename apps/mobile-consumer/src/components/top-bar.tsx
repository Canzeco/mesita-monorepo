import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { HEADER_HEIGHT } from "@/components/header";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, pressedStyle, radius, space } from "@/theme";

/** The Business side's top bar (the web's PhoneTop, MESITA-6327): the menu
 *  button, the open page's name, and the place's photo, which opens Places.
 *  The button wears a row's dot, so its news still shows. */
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
  /** A row's news (Connect Stripe, a credit decision), or null. */
  news: string | null;
  onMenu: () => void;
  onPlace: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.band, { paddingTop: insets.top }]}>
      <View style={styles.row}>
        <Pressable
          testID="menu-button"
          accessibilityRole="button"
          accessibilityLabel={news ? `Open menu: ${news}` : "Open menu"}
          onPress={onMenu}
          style={({ pressed }) => [styles.menu, pressed && pressedStyle]}
        >
          <Icon name="menu" size={24} strokeWidth={2} />
          {news ? <View style={styles.dot} /> : null}
        </Pressable>
        <Text role="strong" numberOfLines={1} style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel={placeLabel} onPress={onPlace} hitSlop={8} style={({ pressed }) => pressed && pressedStyle}>
          <PlacePhoto photo={photo} />
        </Pressable>
      </View>
    </View>
  );
}

/** A place's 28pt photo, or the storefront on grey. */
export function PlacePhoto({ photo, size = 28 }: { photo: string | null; size?: number }) {
  if (photo) return <Image source={{ uri: photo }} style={[styles.photo, { width: size, height: size }]} contentFit="cover" />;
  return (
    <View style={[styles.photo, styles.empty, { width: size, height: size }]}>
      <Icon name="store" size={18} color={colors.muted} />
    </View>
  );
}

const styles = StyleSheet.create({
  band: { backgroundColor: colors.paper, borderBottomWidth: 1, borderBottomColor: colors.border },
  row: { height: HEADER_HEIGHT, flexDirection: "row", alignItems: "center", gap: space.xs, paddingLeft: space.xs, paddingRight: space.lg },
  menu: { width: 44, height: 44, borderRadius: radius.lg, alignItems: "center", justifyContent: "center" },
  dot: { position: "absolute", top: 10, right: 8, width: 6, height: 6, borderRadius: 3, backgroundColor: colors.muted },
  title: { flex: 1 },
  photo: { borderRadius: radius.md, overflow: "hidden" },
  empty: { backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
});
