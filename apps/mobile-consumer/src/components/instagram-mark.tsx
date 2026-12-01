import { StyleSheet, View } from "react-native";

import { colors } from "@/theme";

import { Icon } from "./icon";

/** The web's InstagramStatusMark (MESITA-5296: "if verified use black box
 *  with white palomita … if not verified use yellow box with warning sign …
 *  there is not in between"). Every handle a guest sees wears it. */
export function InstagramMark({ verified, size = "sm" }: { verified: boolean; size?: "sm" | "md" }) {
  // A circle the Instagram badge's size (MESITA-5306): black ✓ is verified on
  // Mesita, never Instagram's blue check.
  const box = size === "md" ? 20 : 14;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={verified ? "Verified on Mesita" : "Not verified on Mesita"}
      testID={verified ? "instagram-verified" : "instagram-not-verified"}
      style={[
        styles.box,
        { width: box, height: box, borderRadius: box / 2 },
        { backgroundColor: verified ? colors.instagramVerified : colors.instagramNotVerified },
      ]}
    >
      <Icon
        name={verified ? "check" : "triangle-alert"}
        size={size === "md" ? 12 : 10}
        strokeWidth={verified ? 3.5 : 2.75}
        color={verified ? colors.onInk : colors.instagramVerified}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", justifyContent: "center" },
});
