import { StyleSheet, View } from "react-native";

import { colors } from "@/theme";

import { Icon } from "./icon";

/** The web's InstagramStatusMark (MESITA-5296: "if verified use black box
 *  with white palomita … if not verified use yellow box with warning sign …
 *  there is not in between"). Every handle a guest sees wears it. */
export function InstagramMark({ verified, size = "sm" }: { verified: boolean; size?: "sm" | "md" }) {
  const box = size === "md" ? 18 : 14;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={verified ? "Verified" : "Not verified"}
      testID={verified ? "instagram-verified" : "instagram-not-verified"}
      style={[
        styles.box,
        { width: box, height: box, borderRadius: size === "md" ? 5 : 4 },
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
