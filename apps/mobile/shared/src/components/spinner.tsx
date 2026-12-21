import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from "react-native";

import { usePalette } from "@/components/palette";
import { radius, spinner } from "@/theme";
import { useT } from "@/lib/i18n/useT";

/** On an ink fill the track is the white head at 40% (the design system's
 *  Spinner), drawn as its own ring so no colour is written here. */
const ON_INK_TRACK_OPACITY = 0.4;

/** The design system's Spinner (assets/design-system/build.py): a ring with a
 *  `fill-strong` track and an ink head, one turn a second; 16 in a button, 24
 *  in a row or a card, 32 for a whole page. On an ink fill the track is white
 *  at 40% and the head white. With Reduce Motion the ring stands still. */
export function Spinner({
  size = "sm",
  onInk = false,
  label: given,
}: {
  size?: "sm" | "md" | "lg";
  onInk?: boolean;
  label?: string;
}) {
  const t = useT();
  const label = given ?? t("app.label.loading2");
  const palette = usePalette();
  const [turn] = useState(() => new Animated.Value(0));
  const [rotate] = useState(() => turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }));
  const [still, setStill] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => live && setStill(v));
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setStill);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  useEffect(() => {
    if (still) {
      turn.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(turn, { toValue: 1, duration: spinner.turnMs, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [still, turn]);
  const { side, ring } = spinner[size];
  const ringStyle = { width: side, height: side, borderRadius: radius.full, borderWidth: ring };
  const head = onInk ? palette.onInk : palette.ink;
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} style={{ width: side, height: side }}>
      <View
        style={[
          ringStyle,
          onInk ? { borderColor: palette.onInk, opacity: ON_INK_TRACK_OPACITY } : { borderColor: palette.bone },
        ]}
      />
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          ringStyle,
          { borderColor: "transparent", borderTopColor: head, transform: [{ rotate }] },
        ]}
      />
    </View>
  );
}
