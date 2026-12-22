import { useEffect, useRef, type ComponentRef } from "react";
import { Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { businessColors as colors, pressedStyle, radius, shadow, space } from "@/theme";

/** One sub-page of a page: its word, a padlock or a count when it has one,
 *  and its one line, which the header shows while it is open (MESITA-7690). */
export type SubPage<T extends string> = { key: T; label: string; locked?: boolean; count?: number; line?: string };
export type SubPages<T extends string> = { label: string; items: readonly SubPage<T>[]; value: T; onPick: (key: T) => void };

/** Up to this many share the row in equal parts; more scroll sideways. */
const EQUAL_MAX = 3;

/** A page's sub-pages, inside its header (the web's SubPageBar, MESITA-7676):
 *  one rounded track a little lighter than the band, every sub-page a target
 *  44 tall, the open one a white chip with dark words. Two or three share the
 *  row in equal parts; more scroll sideways with the open one brought into
 *  view, never a second row and never smaller words. */
export function SubPageBar<T extends string>({ label, items, value, onPick }: SubPages<T>) {
  const row = useRef<ComponentRef<typeof ScrollView>>(null);
  const width = useRef(0);
  const at = useRef(new Map<string, { x: number; w: number }>());
  const few = items.length <= EQUAL_MAX;
  // The open one, centered when the row is wider than the screen.
  const show = (animated: boolean) => {
    const box = at.current.get(value);
    if (box && width.current > 0) row.current?.scrollTo({ x: Math.max(0, box.x - (width.current - box.w) / 2), animated });
  };
  useEffect(() => show(true));
  const chips = items.map((p) => {
    const on = p.key === value;
    const ink = on ? colors.ink : colors.onInk;
    const word = p.count ? `${p.label} (${p.count})` : p.label;
    return (
      <Pressable
        key={p.key}
        accessibilityRole="tab"
        accessibilityLabel={p.locked ? `${word}, locked` : word}
        accessibilityState={{ selected: on }}
        onPress={() => !on && onPick(p.key)}
        onLayout={(e: LayoutChangeEvent) => {
          at.current.set(p.key, { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width });
          if (on) show(false);
        }}
        style={({ pressed }) => [styles.chip, few && styles.equal, on && styles.on, pressed && !on && pressedStyle]}
      >
        <Text role="label" numberOfLines={1} style={{ color: ink }}>
          {word}
        </Text>
        {p.locked ? <Icon name="lock" size={14} color={ink} strokeWidth={2.5} /> : null}
      </Pressable>
    );
  });
  if (few) {
    return (
      <View accessibilityRole="tablist" accessibilityLabel={label} style={[styles.track, styles.inner]}>
        {chips}
      </View>
    );
  }
  return (
    <View style={styles.track}>
      <ScrollView
        ref={row}
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="tablist"
        accessibilityLabel={label}
        contentContainerStyle={[styles.inner, styles.grow]}
        onLayout={(e) => {
          width.current = e.nativeEvent.layout.width;
          show(false);
        }}
      >
        {chips}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { borderRadius: radius.lg, backgroundColor: colors.subPageTrack, overflow: "hidden" },
  inner: { flexDirection: "row", gap: space.xs, padding: space.xs },
  grow: { flexGrow: 1 },
  chip: { minHeight: 44, flexGrow: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, paddingHorizontal: space.lg, borderRadius: radius.md },
  equal: { flex: 1, paddingHorizontal: space.sm },
  on: { backgroundColor: colors.paper, boxShadow: shadow.segment },
});
