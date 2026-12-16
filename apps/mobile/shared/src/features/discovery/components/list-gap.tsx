import { StyleSheet, View } from "react-native";

import { space } from "@/theme";

/** One 8 pt step between rows (the deleted web guest app's ROW_LIST gap-2), Home's and Me › Saved's. */
export function Gap() {
  return <View style={styles.gap} />;
}

/** A card list's padding: 8 all round, as Home draws it. */
export const listPadding = { padding: space.sm } as const;

const styles = StyleSheet.create({
  gap: { height: space.sm },
});
