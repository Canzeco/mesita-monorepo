import { Image } from "expo-image";
import { useId, useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";

import { colors, radius } from "@/theme";

const W = 375;
const H = 144;

/** The guest's visits card as a picture, on Business's Rewards and on the
 *  guest's own card in Mesita Mini (MESITA-8063) (the system's RewardCard, the web's
 *  RewardPicture), as the server draws it in supabase
 *  `_shared/rewards/card-picture.ts`: the place's photo, darker toward its
 *  foot, and one centred row of circles, white once visited. With no photo,
 *  ink with the brand's glow. No words sit on it. */
export function RewardPicture({ photo, total, filled, label }: { photo: string | null; total: number; filled: number; label: string }) {
  // An SVG id takes no colon.
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [broken, setBroken] = useState<string | null>(null);
  const shown = photo && broken !== photo ? photo : null;
  const d = Math.min((W * 0.78) / (total + (total - 1) * 0.42), H * 0.235);
  const gap = d * 0.42;
  const r = d / 2;
  const first = (W - (total * d + (total - 1) * gap)) / 2 + r;
  const cy = H - H * 0.16 - r;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={styles.box}>
      {shown ? <Image source={shown} onError={() => setBroken(shown)} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={{ top: "38%", left: "50%" }} /> : null}
      <Svg viewBox={`0 0 ${W} ${H}`} width="100%" height="100%">
        <Defs>
          <LinearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.photo} stopOpacity={0.16} />
            <Stop offset="0.38" stopColor={colors.photo} stopOpacity={0.26} />
            <Stop offset="0.62" stopColor={colors.photo} stopOpacity={0.62} />
            <Stop offset="1" stopColor={colors.photo} stopOpacity={0.8} />
          </LinearGradient>
          <RadialGradient id={`${id}g`} cx="0.82" cy="0.05" fx="0.82" fy="0.05" r="0.95">
            <Stop offset="0" stopColor={colors.mesitaOne} stopOpacity={0.5} />
            <Stop offset="0.55" stopColor={colors.mesitaOne} stopOpacity={0.12} />
            <Stop offset="1" stopColor={colors.mesitaOne} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={W} height={H} fill={`url(#${id}${shown ? "f" : "g"})`} />
        {Array.from({ length: total }, (_, i) => (
          <Circle
            key={i}
            cx={first + i * (d + gap)}
            cy={cy}
            r={r}
            {...(i < filled ? { fill: colors.onPhoto } : { fill: colors.photo, fillOpacity: 0.38, stroke: colors.onPhoto, strokeOpacity: 0.92, strokeWidth: Math.max(1.25, r * 0.11) })}
          />
        ))}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: "100%", aspectRatio: W / H, borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.ink },
});
