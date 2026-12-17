import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { ScrollView, StyleSheet } from "react-native";

import { space } from "@/theme";

const GAP = 6;

/** ONE SIDEWAYS ROW of a box's choices (Pato, 2026-12-17, MESITA-7256: "make
 *  date and time horizontal scrolling"). It runs to the box's edges, so the
 *  cut chip says there is more, and keeps the picked one in the middle. Every
 *  chip is `width` wide; `onSee` hears which one sits in the middle. */
export function SideRow({ width, count, on, onSee, children }: { width: number; count: number; on: number; onSee?: (index: number) => void; children: ReactNode }) {
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const placed = useRef(false);
  const [view, setView] = useState(0);
  const pitch = width + GAP;
  const lead = space.lg - (view - width) / 2;
  useEffect(() => {
    if (view === 0 || on < 0) return;
    const most = Math.max(0, space.lg * 2 + count * pitch - GAP - view);
    scroller.current?.scrollTo({ x: Math.min(most, Math.max(0, on * pitch + lead)), animated: placed.current });
    placed.current = true;
  }, [view, on, count, pitch, lead]);
  return (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityRole="radiogroup"
      onLayout={(e) => setView(e.nativeEvent.layout.width)}
      scrollEventThrottle={32}
      onScroll={onSee ? (e) => onSee(Math.min(count - 1, Math.max(0, Math.round((e.nativeEvent.contentOffset.x - lead) / pitch)))) : undefined}
      style={styles.bleed}
      contentContainerStyle={styles.row}
    >
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // Box pads its sides by space.lg; the row takes them back.
  bleed: { marginHorizontal: -space.lg },
  row: { gap: GAP, paddingHorizontal: space.lg },
});
