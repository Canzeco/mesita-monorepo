import { Pressable, StyleSheet, View } from "react-native";
import { usePlaceT } from "@/lib/i18n/place-catalog";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import type { PlaceDetail } from "@/generated/shared/place-detail";
import { colors, pressedSoft, radius, space } from "@/theme";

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

/** The Menu tab, the web's (soon-screen.tsx): the open book, "Smart Menu" and
 *  one paragraph, every word in one text style (Pato, MESITA-7144). A tap does
 *  nothing (MESITA-6373). A place with stored menus adds one white card under
 *  it, a row a file, in the same style; a row opens that file. */
export function MenuTab({ place, onOpen }: { place: PlaceDetail; onOpen: (index: number) => void }) {
  const pt = usePlaceT();
  const menus = place.products.menu;
  return (
    <>
      <View style={[styles.empty, menus.length > 0 && styles.overFiles]}>
        <View style={styles.emptyIcon}>
          <Icon name="book-open" size={28} strokeWidth={2} />
        </View>
        <Text role="prose" accessibilityRole="header" style={styles.smartTitle}>Smart Menu</Text>
        <Text role="prose" style={styles.smartText}>{pt("smartMenu")}</Text>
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
  overFiles: { paddingVertical: space.xl },
  smartTitle: { marginTop: space.lg, textAlign: "center" },
  smartText: { maxWidth: 300, textAlign: "center" },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, backgroundColor: colors.paper, overflow: "hidden" },
  row: { padding: space.lg },
  rule: { borderTopWidth: 1, borderColor: colors.border },
});
