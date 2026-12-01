import { Alert, Pressable, StyleSheet } from "react-native";
import Svg, { Path } from "react-native-svg";

import { colors } from "@/theme";

import { Icon } from "./icon";

/** The web's InstagramStatusMark. A circle the Instagram badge's size
 *  (MESITA-5306): a black ✓ verified on Mesita, a grey ? not (MESITA-5341:
 *  "use different sign for X when not verified … unverified gray?"). Tapping it explains it, verified or not. Social's
 *  feed rows show no mark; it lives where the handle is the subject. */
export const INSTAGRAM_MARK_COPY = {
  verified: "This Instagram account is verified on Mesita: its owner proved it by message.",
  notVerified: "This Instagram account hasn't been verified. Anyone can type a handle.",
} as const;

export function InstagramMark({ verified, size = "sm" }: { verified: boolean; size?: "sm" | "md" }) {
  const box = size === "md" ? 20 : 14;
  const label = verified ? "Verified on Mesita" : "Not verified on Mesita";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={verified ? "instagram-verified" : "instagram-not-verified"}
      hitSlop={8}
      onPress={() => Alert.alert(label, verified ? INSTAGRAM_MARK_COPY.verified : INSTAGRAM_MARK_COPY.notVerified)}
      style={[
        styles.box,
        { width: box, height: box, borderRadius: box / 2 },
        { backgroundColor: verified ? colors.instagramVerified : colors.instagramNotVerified },
      ]}
    >
      {verified ? (
        <Icon name="check" size={size === "md" ? 12 : 10} strokeWidth={3.5} color={colors.onInk} />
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
