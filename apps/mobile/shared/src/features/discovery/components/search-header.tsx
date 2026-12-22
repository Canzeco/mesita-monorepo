import { Image } from "expo-image";
import { useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Icon } from "@/components/icon";
import { Pulse } from "@/components/skeleton";
import { Text } from "@/components/text";
import { colors, disabledOpacity, maxFontSizeMultiplier, pressedOpacity, radius, shadow, space, text, weight } from "@/theme";

import { isSpecial, type Chip, type ChipKey } from "../families";
import { useT } from "@/lib/i18n/useT";
import { MEMO_OPEN } from "@/lib/memo-open";

export type Locate = "idle" | "locating" | "located" | "blocked";

type Props = {
  term: string;
  onTerm: (term: string) => void;
  field: RefObject<ComponentRef<typeof TextInput> | null>;
  onFocus: (focused: boolean) => void;
  locate: Locate;
  onLocate: () => void;
  chips: readonly Chip[];
  chosen: ChipKey;
  onChip: (key: ChipKey) => void;
  onMenu: () => void;
  onAsk: () => void;
  /** Hidden once a query runs (the deleted web guest app's chipsHidden). */
  chipsHidden: boolean;
  /** Over the chips: the results list or a sign-in box. */
  children?: ReactNode;
};

/** The floating bar: one pill, Search icon · the field · Locate as a round
 *  button inside it on the right (MESITA-6960: Pato's design 2; bar and chips
 *  a little see-through, `colors.mapGlass`), with Memo a black pill beside
 *  it while it is open (MESITA-7163, MESITA-7217), then Menu pinned and the chips sliding beside it. */
export function SearchHeader({ field, ...props }: Props) {
  const t = useT();
  const [focused, setFocused] = useState(false);
  const filtered = !isSpecial(props.chosen);
  // The web's: the picked chip slides to the middle of the strip (MESITA-5321).
  const chipStrip = useRef<ComponentRef<typeof ScrollView>>(null);
  const stripWidth = useRef(0);
  const chipBoxes = useRef(new Map<string, { x: number; width: number }>());
  useEffect(() => {
    const box = chipBoxes.current.get(props.chosen);
    if (!box || !stripWidth.current) return;
    chipStrip.current?.scrollTo({ x: Math.max(0, box.x + box.width / 2 - stripWidth.current / 2), animated: true });
  }, [props.chosen]);
  return (
    <View pointerEvents="box-none">
      <View style={styles.barRow}>
        <View style={[styles.bar, focused && styles.barFocused]}>
          <View style={styles.query}>
            <Icon strokeWidth={2} name="search" size={16} color={colors.muted} />
            <TextInput
              ref={field}
              value={props.term}
              onChangeText={props.onTerm}
              onFocus={() => {
                setFocused(true);
                props.onFocus(true);
              }}
              onBlur={() => {
                setFocused(false);
                props.onFocus(false);
              }}
              placeholder={t("search.placeholder")}
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              autoComplete="off"
              returnKeyType="search"
              onSubmitEditing={() => field.current?.blur()}
              maxFontSizeMultiplier={maxFontSizeMultiplier}
              style={styles.field}
              testID="search-field"
            />
            {props.term ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t("home.label.clearSearch")} onPress={() => props.onTerm("")} style={styles.clear}>
                <Icon strokeWidth={2} name="x" size={16} color={colors.muted} />
              </Pressable>
            ) : null}
          </View>
          {/* Gone while the bar is open, as the chips are (Pato, MESITA-7137). */}
          {focused || props.chipsHidden ? null : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                props.locate === "locating" ? t("home.label.locating") : props.locate === "located" ? t("home.label.recentreOnYourLocation") : t("home.label.useMyLocation")
              }
              accessibilityState={{ disabled: props.locate === "locating", busy: props.locate === "locating" }}
              disabled={props.locate === "locating"}
              onPress={props.onLocate}
              testID="locate"
              style={({ pressed }) => [styles.locate, pressed && styles.pressedFill]}
            >
              <Pulse on={props.locate === "locating"} style={props.locate === "locating" ? styles.off : undefined}>
                <Icon strokeWidth={2} name="locate-fixed" size={18} color={props.locate === "blocked" ? colors.danger : colors.ink} />
              </Pulse>
            </Pressable>
          )}
        </View>
        {!MEMO_OPEN || focused || props.chipsHidden ? null : (
          <Pressable accessibilityRole="button" accessibilityLabel={t("search.ask.openSpoken")} onPress={props.onAsk} testID="ask" style={({ pressed }) => [styles.ask, pressed && styles.pressedFill]}>
            <Icon strokeWidth={2} name="sparkles" size={16} color={colors.onInk} />
            <Text role="label" tone="onInk">
              {t("search.ask.open")}
            </Text>
          </Pressable>
        )}
      </View>
      <View>
        {props.chipsHidden ? null : (
          <View style={styles.chipRow} pointerEvents="box-none">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={filtered ? t("home.label.menuAFamilyIsChosen") : t("app.label.menu")}
              onPress={props.onMenu}
              testID="menu"
              style={({ pressed }) => [styles.chip, filtered ? styles.chipFiltered : styles.chipOff, pressed && styles.chipPressed]}
            >
              <Icon strokeWidth={2} name="layout-grid" size={16} color={filtered ? colors.danger : colors.ink} />
              <Text role="label" tone={filtered ? "danger" : "ink"}>
                {t("app.label.menu")}
              </Text>
            </Pressable>
            <ScrollView
              ref={chipStrip}
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.chipScroll}
              contentContainerStyle={styles.chips}
              onLayout={(e) => {
                stripWidth.current = e.nativeEvent.layout.width;
              }}
            >
              {props.chips.map((row) => {
                const on = row.key === props.chosen;
                return (
                  <Pressable
                    key={row.key}
                    onLayout={(e) => {
                      const { x, width } = e.nativeEvent.layout;
                      chipBoxes.current.set(row.key, { x, width });
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={row.label}
                    onPress={() => props.onChip(row.key)}
                    style={({ pressed }) => [styles.chip, on ? styles.chipOn : styles.chipOff, pressed && styles.chipPressed]}
                  >
                    <Image source={row.picture} style={styles.chipMark} contentFit="contain" accessible={false} />
                    <Text role="label" tone={on ? "onInk" : "ink"}>
                      {row.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}
        {props.children ? <View style={styles.over}>{props.children}</View> : null}
      </View>
    </View>
  );
}

const FLOAT = { backgroundColor: colors.mapGlass, boxShadow: shadow.float } as const;

const styles = StyleSheet.create({
  barRow: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingTop: 12 },
  bar: {
    ...FLOAT,
    flex: 1,
    minWidth: 0,
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    paddingRight: space.sm,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "transparent",
    borderRadius: radius.full,
  },
  ask: { height: 52, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: 16, borderRadius: radius.full, backgroundColor: colors.ink, boxShadow: shadow.float },
  barFocused: { borderColor: colors.ink },
  // A round grey button inside the pill, on the right.
  locate: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.fill },
  pressedFill: { opacity: pressedOpacity },
  off: { opacity: disabledOpacity },
  // pl-4 around the Search icon, field and clear.
  query: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 4 },
  // letterSpacing 0 on purpose: iOS reuses a text field's native view, and one
  // that last held the sign-in code (type.code, spaced 9) keeps that spacing
  // unless this field sets its own, spreading "Search places" across the bar (MESITA-6335).
  field: { flex: 1, minWidth: 0, height: 50, paddingHorizontal: space.sm, color: colors.ink, ...text.sm, lineHeight: undefined, fontWeight: weight.semibold, letterSpacing: 0 },
  clear: { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: radius.full },
  // pt-1 pl-3, every gap 8; the chips' own row py-2 pr-3 so the shadows show.
  chipRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 4, paddingLeft: 12 },
  chipScroll: { flex: 1, minWidth: 0 },
  chips: { alignItems: "center", gap: 8, paddingVertical: 8, paddingRight: 12 },
  chip: {
    height: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "transparent",
    borderRadius: radius.full,
  },
  chipOff: { backgroundColor: colors.mapGlass, boxShadow: shadow.segment },
  // Picked is ink, as on Home (MESITA-6970).
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink, boxShadow: shadow.segment },
  // A family is picked: white with a red edge, icon and word (Pato picked D4,
  // MESITA-6975: the all-red chip was too loud).
  chipFiltered: { backgroundColor: colors.paper, borderColor: colors.danger, borderWidth: 1.5, boxShadow: shadow.segment },
  chipPressed: { transform: [{ scale: 0.97 }] },
  chipMark: { width: 16, height: 16 },
  over: { position: "absolute", left: 12, right: 12, top: 0, paddingTop: 12, gap: 8 },
});
