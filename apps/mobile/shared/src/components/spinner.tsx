import { useEffect, useState } from "react";
import { Animated, Easing } from "react-native";

import { usePalette } from "@/components/palette";
import { radius, spinner } from "@/theme";
import { useT } from "@/lib/i18n/useT";

/** The web's Spinner: a ring with a muted track and an ink head, one turn a
 *  second. On an ink fill it is white on white at 40%. */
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
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(turn, { toValue: 1, duration: spinner.turnMs, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [turn]);
  const { side, ring } = spinner[size];
  return (
    <Animated.View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={{
        width: side,
        height: side,
        borderRadius: radius.full,
        borderWidth: ring,
        borderColor: onInk ? palette.onInkTrack : palette.fill,
        borderTopColor: onInk ? palette.onInk : palette.ink,
        transform: [{ rotate }],
      }}
    />
  );
}
