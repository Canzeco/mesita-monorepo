import { Alert, Pressable, StyleSheet } from "react-native";

import { colors } from "@/theme";

import { Icon } from "./icon";

/** The web's InstagramStatusMark. A circle the Instagram badge's size
 *  (MESITA-5306), ALWAYS BLACK: ✓ verified on Mesita, ✕ not (MESITA-5330:
 *  "instead of a warning write an X, X means not verified … warning seems
 *  like cyberattack"). Tapping it explains it, verified or not. Social's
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
      style={[styles.box, { width: box, height: box, borderRadius: box / 2 }]}
    >
      <Icon
        name={verified ? "check" : "x"}
        size={size === "md" ? 12 : 10}
        strokeWidth={3.5}
        color={colors.onInk}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", justifyContent: "center", backgroundColor: colors.instagramVerified },
});
