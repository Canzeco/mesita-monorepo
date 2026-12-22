import { useRef, type ComponentRef } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { HEADER_CONTROL, HEADER_HEIGHT } from "@/components/header";
import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, pressedStyle, radius, shadow, space } from "@/theme";

/** A PAGE'S OWN TABS, HOME'S BAR (Pato, 2026-12-16, MESITA-7212: "make better
 *  design for this menu"): rounded boxes, the icon beside its word, the open
 *  one ink, as Places · Social (lens-bar.tsx). They fill the row; when the
 *  words need more, the row scrolls and keeps the open one in view. Tickets
 *  and Referrals.
 *
 *    <PageTabs tabs={[{ id: "gifts", label: "Gifts", icon: "gift" }]} on={tab} onPick={setTab} />
 */
export function PageTabs<T extends string>({ tabs, on, onPick }: { tabs: readonly { id: T; label: string; icon: IconName }[]; on: T; onPick: (id: T) => void }) {
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const places = useRef(new Map<T, number>());
  const show = (id: T, animated: boolean) => scroller.current?.scrollTo({ x: Math.max(0, (places.current.get(id) ?? 0) - 48), animated });
  return (
    <View style={styles.bar}>
      <ScrollView ref={scroller} horizontal alwaysBounceHorizontal={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} accessibilityRole="tablist">
        {tabs.map((tab) => {
          const lit = tab.id === on;
          return (
            <Pressable
              key={tab.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: lit }}
              onLayout={(e) => {
                places.current.set(tab.id, e.nativeEvent.layout.x);
                if (lit) show(tab.id, false);
              }}
              onPress={() => {
                show(tab.id, true);
                onPick(tab.id);
              }}
              style={({ pressed }) => [styles.tab, lit && styles.lit, pressed && styles.pressed]}
            >
              <Icon name={tab.icon} size={16} strokeWidth={2.25} color={lit ? colors.onInk : colors.muted} />
              <Text role="label" tone={lit ? "onInk" : "muted"} numberOfLines={1}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { height: HEADER_HEIGHT, backgroundColor: colors.paper, borderBottomWidth: 1, borderColor: colors.border },
  row: { flexGrow: 1, alignItems: "center", gap: 4, paddingHorizontal: 8 },
  tab: {
    flexGrow: 1,
    height: HEADER_CONTROL,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.xl,
    backgroundColor: colors.paper,
  },
  lit: { backgroundColor: colors.ink, borderColor: colors.ink },
  pressed: { transform: [{ scale: 0.97 }] },
});

/** The SegmentedControl's parts, shared with Home's Places · Social bar. */
export const segmented = StyleSheet.create({
  // The page's band: paper, the page margin each side, a hairline under.
  bar: { height: HEADER_HEIGHT, justifyContent: "center", paddingHorizontal: space.lg, backgroundColor: colors.paper, borderBottomWidth: 1, borderColor: colors.hairline },
  track: { flexDirection: "row", padding: 2, borderRadius: radius.sm, backgroundColor: colors.fill },
  segment: {
    flexGrow: 1,
    height: 32,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: radius.base,
  },
  lit: { backgroundColor: colors.paper, boxShadow: shadow.segment },
  pressed: pressedStyle,
});

