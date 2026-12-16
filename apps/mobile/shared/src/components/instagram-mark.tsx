import { Alert, Pressable, StyleSheet } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useWords } from "@/components/words";

import { colors } from "@/theme";

import { Icon } from "./icon";

/** The deleted web guest app's InstagramStatusMark. A circle the Instagram badge's size
 *  (MESITA-5306): a black ✓ verified on Mesita, a grey ? not (MESITA-5341:
 *  "use different sign for X when not verified … unverified gray?"). Tapping it explains it, verified or not. Social's
 *  feed rows show no mark; it lives where the handle is the subject. */
export function InstagramMark({ verified, size = "sm", onDark = false }: { verified: boolean; size?: "sm" | "md"; onDark?: boolean }) {
  // On a black ground (Me's ink card, MESITA-6332) verified flips to a white
  // circle with an ink ✓, so it does not vanish; not verified stays grey.
  const fill = verified ? (onDark ? colors.onInk : colors.instagramVerified) : colors.instagramNotVerified;
  const glyph = verified && onDark ? colors.ink : colors.onInk;
  const box = size === "md" ? 20 : 14;
  const words = useWords();
  const label = verified ? words.verifiedOnMesita : words.notVerifiedOnMesita;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={verified ? "instagram-verified" : "instagram-not-verified"}
      hitSlop={8}
      onPress={() => Alert.alert(label, verified ? words.verifiedLine : words.notVerifiedLine)}
      style={[
        styles.box,
        { width: box, height: box, borderRadius: box / 2 },
        { backgroundColor: fill },
      ]}
    >
      {verified ? (
        <Icon name="check" size={size === "md" ? 12 : 10} strokeWidth={3.5} color={glyph} />
      ) : (
        // The web's question mark, at the ✓'s stroke.
        <Svg width={size === "md" ? 12 : 10} height={size === "md" ? 12 : 10} viewBox="0 0 24 24" fill="none" stroke={colors.onInk} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M8.5 8.5a3.5 3.5 0 0 1 6.8 1.2c0 2.3-3.3 3.3-3.3 4.8" />
          <Path d="M12 19.5h.01" />
        </Svg>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", justifyContent: "center" },
});
