import { useEffect, useState } from "react";
import { Animated, Easing } from "react-native";

/** A panel that slides in and back out: `slide` runs 0 to 1 in `ms` as `open`
 *  turns on, and back as it turns off; `shown` says when to mount it. */
export function useSlide(open: boolean, ms: number): { slide: Animated.Value; shown: boolean } {
  const [slide] = useState(() => new Animated.Value(0));
  // Mounted while open or sliding out.
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  useEffect(() => {
    Animated.timing(slide, { toValue: open ? 1 : 0, duration: ms, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(({ finished }) => {
      if (finished && !open) setShown(false);
    });
  }, [open, slide, ms]);
  return { slide, shown };
}
