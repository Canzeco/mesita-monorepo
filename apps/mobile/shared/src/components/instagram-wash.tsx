import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";

import { colors } from "@/theme";

/** Instagram's own gradient behind a card (Pato, MESITA-7390): orange in the
 *  bottom right corner, then pink, purple and blue at the top left, so white
 *  words on the left stay readable. Fills its parent, which clips it. */
export function InstagramWash() {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const cx = box.width * 1.06;
  const cy = box.height * 1.12;
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      {box.width > 0 ? (
        <Svg width={box.width} height={box.height} accessible={false}>
          <Defs>
            <RadialGradient id="instagram-wash" gradientUnits="userSpaceOnUse" cx={cx} cy={cy} fx={cx} fy={cy} r={Math.hypot(cx, cy)}>
              <Stop offset="0" stopColor={colors.instagramMarkStart} />
              <Stop offset="0.15" stopColor={colors.instagramMarkMid1} />
              <Stop offset="0.38" stopColor={colors.instagramMarkMid2} />
              <Stop offset="0.68" stopColor={colors.instagramPurple} />
              <Stop offset="1" stopColor={colors.instagramMarkEnd} />
            </RadialGradient>
          </Defs>
          <Rect width={box.width} height={box.height} fill="url(#instagram-wash)" />
        </Svg>
      ) : null}
    </View>
  );
}
