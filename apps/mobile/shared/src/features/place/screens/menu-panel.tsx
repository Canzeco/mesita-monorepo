import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";
import { usePlaceT } from "@/lib/i18n/place-catalog";

import { FAMILY_PICTURES } from "@/components/family-pictures";
import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import type { PlaceDetail } from "@/generated/shared/place-detail";
import { colors, pressedSoft, radius, shadow, space, weight } from "@/theme";

/** The web's PlaceEmptyScreen (empty-screen.tsx): a 56pt grey tile with a
 *  28pt ink glyph, the 18pt title 16pt under it, the line 14pt muted and
 *  centred. Reviews' none-yet and an empty Social wear it. */
export function EmptyScreen({ icon, title, line }: { icon: IconName; title: string; line?: string }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Icon name={icon} size={28} strokeWidth={2} />
      </View>
      <Text role="heading" style={styles.emptyTitle}>{title}</Text>
      {line ? <Text role="prose" tone="muted" style={styles.emptyLine}>{line}</Text> : null}
    </View>
  );
}

/** Three dishes, each wearing what Smart Menu adds: an order, a video, a
 *  question to the AI. A picture, never the place's own dishes: the app's food
 *  pictures, as its font draws no emoji. */
const DISHES: { dish: string; icon: IconName; big?: boolean }[] = [
  { dish: "tacos", icon: "plus" },
  { dish: "italian", icon: "play", big: true },
  { dish: "sweet", icon: "sparkles" },
];

const ROWS = [
  { icon: "receipt", title: "smartMenuOrder", line: "smartMenuOrderLine" },
  { icon: "images", title: "smartMenuSee", line: "smartMenuSeeLine" },
  { icon: "sparkles", title: "smartMenuAsk", line: "smartMenuAskLine" },
] as const;

/** The Menu tab, the web's (soon-screen.tsx, MESITA-7405): one card, the
 *  picture, "Smart Menu" with its Coming soon tag, then three short rows. A
 *  tap does nothing (MESITA-6373). A place with stored menus adds one white
 *  card under it, a row a file; a row opens that file. */
export function MenuTab({ place, onOpen }: { place: PlaceDetail; onOpen: (index: number) => void }) {
  const pt = usePlaceT();
  const menus = place.products.menu;
  return (
    <>
      <View style={styles.card}>
        <View style={styles.picture} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {DISHES.map(({ dish, icon, big }) => (
            <View key={dish} style={[styles.dish, big && styles.dishBig]}>
              <Image source={FAMILY_PICTURES[dish]} style={big ? styles.foodBig : styles.food} contentFit="contain" />
              <View style={styles.badge}>
                <Icon name={icon} size={14} strokeWidth={2.5} color={colors.onInk} fill={icon === "play"} />
              </View>
            </View>
          ))}
        </View>
        <View style={styles.smart}>
          <View style={styles.smartHead}>
            <Text role="heading" accessibilityRole="header" style={styles.smartTitle}>Smart Menu</Text>
            <View style={styles.soon}>
              <Text role="meta" style={styles.soonText}>{pt("smartMenuSoon")}</Text>
            </View>
          </View>
          {ROWS.map(({ icon, title, line }, index) => (
            <View key={title} style={[styles.feature, index > 0 && styles.rule]}>
              <View style={styles.chip}>
                <Icon name={icon} size={20} strokeWidth={2} />
              </View>
              <View style={styles.featureText}>
                <Text role="label">{pt(title)}</Text>
                <Text role="prose" tone="muted">{pt(line)}</Text>
              </View>
            </View>
          ))}
        </View>
      </View>
      {menus.length ? (
        <View style={styles.card}>
          {menus.map((item, index) => (
            <Pressable key={item.url} accessibilityRole="button" onPress={() => onOpen(index)} style={({ pressed }) => [styles.row, index > 0 && styles.rule, pressed && pressedSoft]}>
              <Text role="prose">{item.name || "Menu"}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: "center", paddingHorizontal: space.xl, paddingVertical: 64 },
  emptyIcon: { width: 56, height: 56, borderRadius: radius.xl, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  // tracking-tight on the 18pt title.
  emptyTitle: { marginTop: space.lg, textAlign: "center", letterSpacing: -0.45 },
  emptyLine: { marginTop: 6, maxWidth: 260, textAlign: "center" },
  picture: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 14, paddingVertical: space.xxl, backgroundColor: colors.fill },
  dish: { width: 64, height: 64, borderRadius: radius.xl, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center", boxShadow: shadow.rest },
  dishBig: { width: 88, height: 88 },
  food: { width: 40, height: 40 },
  foodBig: { width: 56, height: 56 },
  badge: { position: "absolute", right: -8, bottom: -8, width: 28, height: 28, borderRadius: radius.full, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  smart: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.xs },
  smartHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, marginBottom: space.sm },
  smartTitle: { letterSpacing: -0.45, flexShrink: 1 },
  soon: { backgroundColor: colors.fill, borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: space.xs },
  soonText: { fontWeight: weight.semibold },
  feature: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md },
  featureText: { flex: 1 },
  chip: { width: 40, height: 40, borderRadius: radius.lg, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, backgroundColor: colors.paper, overflow: "hidden" },
  row: { padding: space.lg },
  rule: { borderTopWidth: 1, borderColor: colors.border },
});
