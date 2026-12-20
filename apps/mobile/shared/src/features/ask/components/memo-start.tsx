import { Image } from "expo-image";
import { useRef, type ComponentRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { factsOf, type CatalogPlace } from "@/features/discovery";
import { useT } from "@/lib/i18n/useT";
import { useSeenCard } from "@/lib/seen-places";
import { colors, pressedStyle, space, text, weight } from "@/theme";

import { OpenLine } from "./memo-places";

const TRY = [
  ["near", "map-pin"],
  ["open", "clock"],
  ["book", "calendar-check"],
  ["mine", "calendar-clock"],
] as const satisfies readonly (readonly [string, IconName])[];

/** Before the first question (MESITA-7184, the web's Start): four
 *  simple questions in one card, only ones Mesita has the data to answer, and
 *  a place that is open now (none, no card). */
export function MemoStart({ near, disabled, onPick, onOpen }: {
  near: CatalogPlace | null;
  disabled: boolean;
  onPick: (words: string) => void;
  onOpen: (id: string) => void;
}) {
  const t = useT();
  return (
    <View style={styles.page}>
      <View style={styles.head}>
        <Text style={styles.title} accessibilityRole="header">{t("search.ask.title")}</Text>
        <Text tone="muted">{t("search.ask.line")}</Text>
      </View>
      <View style={styles.card}>
        {TRY.map(([key, icon], i) => (
          <Pressable key={key} accessibilityRole="button" disabled={disabled} onPress={() => onPick(t(`search.ask.try.${key}`))} style={({ pressed }) => [styles.row, i > 0 && styles.line, pressed && pressedStyle]}>
            <Icon name={icon} size={20} strokeWidth={2} />
            <Text role="rowStrong" style={styles.fill}>{t(`search.ask.try.${key}`)}</Text>
            <Icon name="chevron-right" size={18} color={colors.muted} />
          </Pressable>
        ))}
      </View>
      {near ? (
        <View style={styles.around}>
          <Text role="payLine" accessibilityRole="header">{t("search.ask.around")}</Text>
          <NearCard near={near} onOpen={() => onOpen(near.id)} />
        </View>
      ) : null}
    </View>
  );
}

function NearCard({ near, onOpen }: { near: CatalogPlace; onOpen: () => void }) {
  const facts = factsOf(near);
  const card = useRef<ComponentRef<typeof View>>(null);
  useSeenCard(card, near.id, "memo");
  return (
    <Pressable ref={card} accessibilityRole="button" onPress={onOpen} style={({ pressed }) => [styles.card, styles.fill, pressed && pressedStyle]} testID="ask-near">
      <Image source={near.photo} style={styles.photo} contentFit="cover" accessible={false} />
      <View style={styles.words}>
        <Text role="payLine" numberOfLines={1}>{near.name}</Text>
        {facts.kind ? <Text role="small" tone="muted" numberOfLines={1}>{facts.kind}</Text> : null}
        <OpenLine open={facts.open} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: space.xl },
  fill: { flex: 1 },
  head: { gap: 6 },
  title: { ...text["3xl"], fontWeight: weight.bold, letterSpacing: -0.45 },
  card: { borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, overflow: "hidden" },
  row: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 14, paddingLeft: space.lg, paddingRight: 14 },
  line: { borderTopWidth: 1, borderColor: colors.border },
  // What is left of the screen, never so little that the photo is a strip.
  around: { flexGrow: 1, minHeight: 260, gap: space.md },
  photo: { flex: 1, width: "100%", backgroundColor: colors.bone },
  words: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: 14 },
});
