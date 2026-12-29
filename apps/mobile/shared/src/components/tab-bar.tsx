import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { Component, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CountBubble } from "@/components/count-bubble";
import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { useKeyboardHeight } from "@/components/use-keyboard-height";
import { colors, radius, space } from "@/theme";

// THE SYSTEM'S TAB BAR (MESITA-7515, rollout MESITA-7502; source
// assets/design-system/build.py › TabBar). Mesita's own bar, never Apple's
// bubble menu (Pato, 2026-11-28, MESITA-5102): the translucent `bar` with a
// `separator` hairline on top; four items, each a 24pt icon (stroke 2) over
// an 11/13 semibold label (caption-2). Resting items are grey, the icon
// `faint` at 24pt and the word `muted`; the lit item is a white 20pt icon on
// the tint capsule, its word in `tint-text`. Me wears the guest's photo
// (24pt, ringed in `tint-text` when lit) and the count bubble on its top
// right. The bar pads the bottom safe area.
//
// THE DARK TONE (MESITA-8094, MESITA-8122; Pato, 2026-12-27: the bottom menu
// dark): the same bar on `ink` with no hairline. Resting items are
// `onInkSoft`; the lit item is an `ink` icon on the same tint capsule, its
// word `onInk`; Me's lit ring is the tint, and the count bubble is ringed in
// the bar's ground. Passed in: without `tone` the bar is the one above.

export type TabItem = {
  /** The tab's route name in the (tabs) navigator. */
  route: string;
  label: string;
  icon: IconName;
};

type TabRoute = { key: string; name: string };

type Props = {
  items: readonly TabItem[];
  routes: readonly TabRoute[];
  focusedKey: string;
  /** The tabs navigator's own press: emits tabPress (re-tap scrolls to the
   *  top or pops to the root) and switches tabs. */
  onPress: (route: TabRoute, focused: boolean) => void;
  /** The guest's photo on Me, when they have one. */
  avatarUrl: string | null;
  /** Me's bubble: the sum of the red counts on Me's cells (MESITA-7387). */
  unseen: number;
  /** The unseen count as the screen reader speaks it ("3 unseen"), in the
   *  language on screen; Me's label carries it while the bubble shows. */
  unseenSpoken: string;
  /** The bar with Discovery hidden; left out, the system's light bar. */
  tone?: "dark";
};

export function TabBar(props: Props) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  // Android only: iPhone's keyboard lies over the bar, and a bar that left would
  // make the page taller after its scroller measured the keyboard, hiding the
  // last button by the bar's own height (MESITA-7143).
  if (keyboard > 0 && Platform.OS !== "ios") return null;
  const dark = props.tone === "dark";
  return (
    <View style={[styles.bar, dark && styles.barDark, { paddingBottom: Math.max(insets.bottom, 2) }]} role="tablist">
      <View style={styles.row}>
        {props.items.map((item) => {
          const route = props.routes.find((r) => r.name === item.route);
          if (!route) return null;
          const focused = route.key === props.focusedKey;
          const photo = item.route === "me" && props.avatarUrl ? props.avatarUrl : null;
          // The bubble is drawn, not read (accessible={false}): its count rides on the label.
          const bubble = item.route === "me" && props.unseen > 0;
          return (
            <Pressable
              key={route.key}
              role="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={bubble ? `${item.label}, ${props.unseenSpoken}` : item.label}
              onPress={() => {
                if (!focused) void Haptics.selectionAsync().catch(() => undefined);
                props.onPress(route, focused);
              }}
              style={styles.item}
            >
              <View style={[styles.icon, focused && !photo && styles.iconOn]}>
                {photo ? (
                  <View style={[styles.photoFrame, focused && (dark ? styles.photoOnDark : styles.photoOn)]}>
                    <Image source={photo} style={styles.photo} contentFit="cover" />
                  </View>
                ) : (
                  <Icon name={item.icon} size={focused ? 20 : 24} color={dark ? (focused ? colors.ink : colors.onInkSoft) : focused ? colors.onInk : colors.inkRing} strokeWidth={2} />
                )}
                {bubble ? (
                  <View style={styles.bubbleSpot}>
                    <CountBubble count={props.unseen} ring={dark ? colors.ink : undefined} />
                  </View>
                ) : null}
              </View>
              <Text role="meta" tone={dark ? (focused ? "onInk" : "onInkSoft") : focused ? "tabActive" : "muted"} numberOfLines={1} maxFontSizeMultiplier={1}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

type FallbackProps = {
  children: ReactNode;
  tone?: "dark";
  items: readonly TabItem[];
  onPick: (route: string) => void;
  onError: (error: unknown) => void;
};

/** A bar that throws must not strand the guest: four plain words that still
 *  switch tabs, and the drawn bar again on the next navigation. */
export class TabBarBoundary extends Component<FallbackProps, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    this.props.onError(error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View style={[styles.bar, this.props.tone === "dark" && styles.barDark, styles.row, styles.fallback]}>
        {this.props.items.map((item) => (
          <Pressable
            key={item.route}
            role="tab"
            onPress={() => {
              this.setState({ failed: false });
              this.props.onPick(item.route);
            }}
            style={styles.item}
          >
            <Text role="label" tone={this.props.tone === "dark" ? "onInk" : "ink"}>{item.label}</Text>
          </Pressable>
        ))}
      </View>
    );
  }
}

const styles = StyleSheet.create({
  // .tb: background var(--bar); border-top 1px var(--separator); padding 6px 0 2px
  bar: {
    backgroundColor: colors.bar,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
    paddingTop: 6,
  },
  barDark: { backgroundColor: colors.ink, borderTopWidth: 0 },
  row: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-around" },
  // .tab: flex 1; min-height 49; column, centred; gap 2
  item: { flex: 1, minWidth: 0, minHeight: 49, alignItems: "center", justifyContent: "center", gap: 2 },
  iconOn: { backgroundColor: colors.buttonMain },
  icon: { position: "relative", width: 44, height: 28, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  photo: { width: 24, height: 24, borderRadius: radius.full },
  // The ring sits outside the 24pt photo: clear at rest, tint-text when lit.
  photoFrame: { width: 28, height: 28, borderRadius: radius.full, borderWidth: 2, borderColor: "transparent", alignItems: "center", justifyContent: "center" },
  photoOn: { borderColor: colors.tabActive },
  photoOnDark: { borderColor: colors.buttonMain },
  // .bub: top -6, right -12 of the 24pt icon (the 28pt box adds 2 a side).
  bubbleSpot: { position: "absolute", top: -4, right: -10 },
  fallback: { paddingVertical: space.md },
});
