import { useRef, type ComponentRef } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { HEADER_HEIGHT } from "@/components/header";
import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, pressedStyle, radius, shadow, space } from "@/theme";

/** A PAGE'S OWN TABS: the design system's SegmentedControl (build.py,
 *  MESITA-7511, rollout MESITA-7502). A grey `fill` track (corner 8, 2 in),
 *  the lit segment `paper` with `shadow-segment` (corner 6), 13 semibold,
 *  the words and the 14 icons `ink` on every segment: this is where you are,
 *  not an action, so no pink. The segments fill the track; when the words
 *  need more (Tickets' five), the track scrolls and keeps the lit one in view.
 *  Tickets, Reservations and Referrals; Home's Places · Social wears the same
 *  look (lens-bar.tsx).
 *
 *    <PageTabs tabs={[{ id: "gifts", label: "Gifts", icon: "gift" }]} on={tab} onPick={setTab} />
 */
export function PageTabs<T extends string>({ tabs, on, onPick }: { tabs: readonly { id: T; label: string; icon: IconName }[]; on: T; onPick: (id: T) => void }) {
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const places = useRef(new Map<T, number>());
  const show = (id: T, animated: boolean) => scroller.current?.scrollTo({ x: Math.max(0, (places.current.get(id) ?? 0) - 48), animated });
  return (
    <View style={segmented.bar}>
      <View style={segmented.track}>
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
                style={({ pressed }) => [segmented.segment, lit && segmented.lit, pressed && segmented.pressed]}
              >
                <Icon name={tab.icon} size={14} strokeWidth={2.25} color={colors.ink} />
                <Text role="chip" numberOfLines={1}>{tab.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
}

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

const styles = StyleSheet.create({
  row: { flexGrow: 1 },
});
