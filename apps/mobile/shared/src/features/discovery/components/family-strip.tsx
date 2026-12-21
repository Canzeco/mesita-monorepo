import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, StyleSheet, View, type LayoutRectangle } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, radius } from "@/theme";

import { isSpecial, type Chip, type ChipKey } from "../families";
import { FamilyChip } from "./family-chip";
import { useT } from "@/lib/i18n/useT";

type Props = {
  chips: readonly Chip[];
  chosen: ChipKey;
  onSelect: (key: ChipKey) => void;
  onMenu: () => void;
  /** The Categories window is up: Menu turns ink with an X (the web's open state). */
  menuOpen?: boolean;
  /** Where the row was left: Home's strip is remounted as the list's header
   *  (MESITA-5182) and opens where it was, not at the start. */
  startX?: number;
  onScrollX?: (x: number) => void;
};

/** Menu pinned at the left, the chips sliding beside it. The chosen chip
 *  scrolls into view with an 8 pt margin, as the web's does. */
export function FamilyStrip({ chips, chosen, onSelect, onMenu, menuOpen = false, startX = 0, onScrollX }: Props) {
  const t = useT();
  const filtered = !isSpecial(chosen);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const boxes = useRef(new Map<ChipKey, LayoutRectangle>());
  // The first value only: later ones are this row's own scrolling.
  const [start] = useState(startX);
  const view = useRef({ x: start, width: 0 });
  // Reads only refs, so one function for the strip's life.
  const reveal = useCallback((key: ChipKey) => {
    const box = boxes.current.get(key);
    if (!box || view.current.width === 0) return;
    const { x, width } = view.current;
    if (box.x - 8 < x) scroller.current?.scrollTo({ x: Math.max(0, box.x - 8), animated: true });
    else if (box.x + box.width + 8 > x + width) scroller.current?.scrollTo({ x: box.x + box.width + 8 - width, animated: true });
  }, []);
  // On a change, and once the chosen chip first reports where it is.
  useEffect(() => reveal(chosen), [chosen, reveal]);
  return (
    <View style={styles.strip}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={filtered ? t("home.label.menuAFamilyIsChosen") : t("app.label.menu")}
        accessibilityState={{ expanded: menuOpen }}
        onPress={onMenu}
        testID="menu"
        style={({ pressed }) => [styles.menu, pressed && styles.pressed]}
      >
        <View style={[styles.square, filtered && styles.filtered, menuOpen && styles.open]}>
          {menuOpen ? (
            <Icon strokeWidth={2.5} name="x" size={16} color={colors.onInk} />
          ) : (
            <Icon strokeWidth={2.25} name="layout-grid" size={16} color={filtered ? colors.danger : colors.ink} />
          )}
        </View>
        <Text role="meta" tone="muted">
          {t("app.label.menu")}
        </Text>
      </Pressable>
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        onLayout={(e) => (view.current.width = e.nativeEvent.layout.width)}
        contentOffset={{ x: start, y: 0 }}
        onScroll={(e) => {
          view.current.x = e.nativeEvent.contentOffset.x;
          onScrollX?.(view.current.x);
        }}
        scrollEventThrottle={64}
      >
        {chips.map((chip) => (
          <View
            key={chip.key}
            onLayout={(e) => {
              const first = !boxes.current.has(chip.key);
              boxes.current.set(chip.key, e.nativeEvent.layout);
              if (first && chip.key === chosen) reveal(chip.key);
            }}
          >
            <FamilyChip chip={chip} on={chip.key === chosen} onPress={() => onSelect(chip.key)} />
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  // 84 high, 1.5 headers (MESITA-5216), the circles and names centred.
  strip: {
    height: 84,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.paper,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  menu: { minWidth: 56, alignItems: "center", gap: 2, paddingBottom: 4, marginLeft: 8, marginRight: 2 },
  pressed: { transform: [{ scale: 0.96 }] },
  square: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    // A circle like the families (MESITA-5220: "make menu rounded not squared").
    borderRadius: radius.full,
    // At rest it wears the families' Chip: fill, no edge (MESITA-7509).
    backgroundColor: colors.fill,
  },
  // A family is picked: light red with a red edge and icon, not solid red
  // (Pato, MESITA-6978: "not completely red but kinda red").
  filtered: { borderColor: colors.danger, borderWidth: 1.5, backgroundColor: colors.dangerSoft },
  open: { borderColor: colors.ink, backgroundColor: colors.ink },
  row: { gap: 2, paddingHorizontal: 4 },
});
