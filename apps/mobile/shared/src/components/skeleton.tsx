import { useEffect, useState, type ReactNode } from "react";
import { Animated, Easing, View, type StyleProp, type ViewStyle } from "react-native";

import { usePalette } from "@/components/palette";
import { radius } from "@/theme";

/** Pulse's rhythm: opacity 1 → 0.5 → 1 every 2 s (the web's animate-pulse). */
const PULSE_MS = 2000;

/** A loading placeholder, as on the web (MESITA-5317): still, never pulsing,
 *  in the one bone grey a step darker than the page. */
export function Skeleton({ style }: { style?: StyleProp<ViewStyle> }) {
  const palette = usePalette();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ backgroundColor: palette.bone, borderRadius: radius.lg }, style]}
    />
  );
}

/** The web's animate-pulse on any child (Search's locate icon while it looks). */
export function Pulse({ on, style, children }: { on: boolean; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!on) {
      opacity.setValue(1);
      return;
    }
    const half = { duration: PULSE_MS / 2, easing: Easing.bezier(0.4, 0, 0.6, 1), useNativeDriver: true };
    const loop = Animated.loop(
      Animated.sequence([Animated.timing(opacity, { ...half, toValue: 0.5 }), Animated.timing(opacity, { ...half, toValue: 1 })]),
    );
    loop.start();
    return () => loop.stop();
  }, [on, opacity]);
  return <Animated.View style={[style, { opacity }]}>{children}</Animated.View>;
}
