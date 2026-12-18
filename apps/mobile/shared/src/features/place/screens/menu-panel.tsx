import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";
import { usePlaceT } from "@/lib/i18n/place-catalog";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import type { PlaceDetail } from "@/generated/shared/place-detail";
import { colors, pressedSoft, radius, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

const SMART_MENU = require("../../../../assets/place/smart-menu.svg");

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

/** The Menu tab, the web's (soon-screen.tsx, MESITA-7429): one drawing,
 *  an open menu with dishes on it, "Smart Menu" and one short line. A tap does nothing (MESITA-6373).
 *  A place with stored menus adds one white card under it, a row a file; a
 *  row opens that file. */
export function MenuTab({ place, onOpen }: { place: PlaceDetail; onOpen: (index: number) => void }) {
  const t = useT();
  const pt = usePlaceT();
  const menus = place.products.menu;
  return (
    <>
      <View style={styles.soon}>
        <Image source={SMART_MENU} style={styles.soonDrawing} contentFit="contain" accessible={false} />
        <Text role="heading" style={styles.soonTitle}>{t("place.label.smartMenu")}</Text>
        <Text role="prose" tone="muted" style={styles.emptyLine}>{pt("smartMenu")}</Text>
      </View>
      {menus.length ? (
        <View style={styles.card}>
          {menus.map((item, index) => (
            <Pressable key={item.url} accessibilityRole="button" onPress={() => onOpen(index)} style={({ pressed }) => [styles.row, index > 0 && styles.rule, pressed && pressedSoft]}>
              <Text role="prose">{item.name || t("app.label.menu")}</Text>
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
  soon: { alignItems: "center", paddingHorizontal: space.xl, paddingVertical: 40 },
  soonDrawing: { width: 240, height: 172 },
  soonTitle: { marginTop: 20, textAlign: "center", letterSpacing: -0.45 },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, backgroundColor: colors.paper, overflow: "hidden" },
  row: { padding: space.lg },
  rule: { borderTopWidth: 1, borderColor: colors.border },
});
