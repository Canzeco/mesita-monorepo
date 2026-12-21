import { StyleSheet, View } from "react-native";

import { space } from "@/theme";

/** One 16 pt step between cards, Home's and Me › Saved's: the page margin, so every edge and gap reads as one value (MESITA-7638). */
export function Gap() {
  return <View style={styles.gap} />;
}

/** A card list's padding: the system's page margin (space-lg, 16) all round, as Home draws it. */
export const listPadding = { padding: space.lg } as const;

const styles = StyleSheet.create({
  gap: { height: space.lg },
});
