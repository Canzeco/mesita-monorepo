import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { usePlaceT } from "@/lib/i18n/place-catalog";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import type { PlaceDetail } from "@/generated/shared/place-detail";
import { colors, pressedSoft, radius, space } from "@/theme";

/** The web's PlaceEmptyScreen (empty-screen.tsx): a 56pt grey tile with a
 *  28pt ink glyph, the 18pt title 16pt under it, the lines 14pt muted and
 *  centred. The Menu tab's Soon screen and Reviews' none-yet wear it. */
export function EmptyScreen({ icon, title, line, items }: { icon: IconName; title: string; line?: string; items?: ReactNode[] }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Icon name={icon} size={28} strokeWidth={2} />
      </View>
      <Text role="heading" style={styles.emptyTitle}>{title}</Text>
      {line ? <Text role="prose" tone="muted" style={styles.emptyLine}>{line}</Text> : null}
      {items?.length ? <View style={styles.emptyItems}>{items}</View> : null}
    </View>
  );
}

/** The Menu tab: the web's Soon screen (soon-screen.tsx), the open book and
 *  "Smart Menu", what it will do, then Coming soon. A place with stored menus
 *  lists them in one white card, a row opens that file. */
export function MenuTab({ place, onMenu, onOpen }: { place: PlaceDetail; onMenu: () => void; onOpen: (index: number) => void }) {
  const pt = usePlaceT();
  if (!place.products.menu.length) {
    return (
      <Pressable accessibilityRole="button" onPress={onMenu}>
        <EmptyScreen
          icon="book-open"
          title="Smart Menu"
          items={[
            <Text key="lead" role="label" style={styles.center}>{pt("soonLead")}</Text>,
            <Text key="where" role="prose" tone="muted" style={styles.center}>{pt("soonWhere")}</Text>,
            <Text key="menu" role="prose" tone="muted" style={[styles.center, styles.gap]}>{pt("soonMenu")}</Text>,
            <Text key="soon" role="prose" tone="muted" style={[styles.center, styles.gap]}>{pt("soonComing")}</Text>,
          ]}
        />
      </Pressable>
    );
  }
  return (
    <View style={styles.card}>
      {place.products.menu.map((item, index) => (
        <Pressable key={item.url} accessibilityRole="button" onPress={() => onOpen(index)} style={({ pressed }) => [styles.row, index > 0 && styles.rule, pressed && pressedSoft]}>
          <Text role="label">{item.name || "Menu"}</Text>
          {item.updated_label ? <Text role="caption" tone="muted">{item.updated_label}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: "center", paddingHorizontal: space.xl, paddingVertical: 64 },
  emptyIcon: { width: 56, height: 56, borderRadius: radius.xl, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  // tracking-tight on the 18pt title.
  emptyTitle: { marginTop: space.lg, textAlign: "center", letterSpacing: -0.45 },
  emptyLine: { marginTop: 6, maxWidth: 260, textAlign: "center" },
  emptyItems: { marginTop: 6, alignItems: "center" },
  center: { textAlign: "center" },
  gap: { marginTop: space.md },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, backgroundColor: colors.paper, overflow: "hidden" },
  row: { gap: 2, padding: space.lg },
  rule: { borderTopWidth: 1, borderColor: colors.border },
});
