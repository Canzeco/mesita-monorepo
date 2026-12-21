import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Pressable, StyleSheet } from "react-native";

import { usePalette } from "@/components/palette";
import { colors, disabledOpacity, motion, shadow } from "@/theme";

/** The system's Switch (assets/design-system/build.py, MESITA-7510): a 51×31
 *  capsule, `switch-off` when off, `tint` when on, a 27pt white knob with the
 *  segment shadow that slides in 150 ms (it jumps with Reduce Motion).
 *  `pending` holds it still at the system's off opacity. Inside the Business
 *  frame "on" is that app's action colour (docs/design/console-kits.md).
 *  `onColor`/`offColor` are only for a switch on a dark card. */
export function Switch({ on, pending = false, onPress, label, onColor, offColor }: { on: boolean; pending?: boolean; onPress: () => void; label: string; onColor?: string; offColor?: string }) {
  const palette = usePalette();
  const [x] = useState(() => new Animated.Value(on ? 1 : 0));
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
    if (still) x.setValue(on ? 1 : 0);
    else Animated.timing(x, { toValue: on ? 1 : 0, duration: motion.fast, useNativeDriver: true }).start();
  }, [on, still, x]);
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on, disabled: pending }}
      disabled={pending}
      onPress={onPress}
      hitSlop={8}
      style={[styles.track, { backgroundColor: on ? (onColor ?? palette.switchOn) : (offColor ?? palette.switchOff) }, pending && styles.pending]}
    >
      <Animated.View style={[styles.knob, { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, 20] }) }] }]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: { width: 51, height: 31, borderRadius: 16, padding: 2, justifyContent: "center" },
  knob: { width: 27, height: 27, borderRadius: 14, backgroundColor: colors.paper, boxShadow: shadow.segment },
  pending: { opacity: disabledOpacity },
});
