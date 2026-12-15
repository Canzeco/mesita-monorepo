import { useEffect, useState } from "react";
import { Animated, Pressable, StyleSheet } from "react-native";

import { usePalette } from "@/components/palette";
import { colors, disabledOpacity, motion } from "@/theme";

/** The Business config switch (web-business ui/config Switch): a 48×28 pill,
 *  the action colour when on, a 20pt knob. `pending` holds it still. */
export function Switch({ on, pending = false, onPress, label, onColor, offColor }: { on: boolean; pending?: boolean; onPress: () => void; label: string; onColor?: string; offColor?: string }) {
  const palette = usePalette();
  const [x] = useState(() => new Animated.Value(on ? 1 : 0));
  useEffect(() => {
    Animated.timing(x, { toValue: on ? 1 : 0, duration: motion.fast, useNativeDriver: true }).start();
  }, [on, x]);
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on, disabled: pending }}
      disabled={pending}
      onPress={onPress}
      hitSlop={8}
      style={[styles.track, { backgroundColor: on ? (onColor ?? palette.business) : (offColor ?? palette.switchOff) }, pending && styles.pending]}
    >
      <Animated.View style={[styles.knob, { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [4, 24] }) }] }]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: { width: 48, height: 28, borderRadius: 14, justifyContent: "center" },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.onBusiness, boxShadow: "0 1px 2px rgba(0, 0, 0, 0.2)" },
  pending: { opacity: disabledOpacity },
});
