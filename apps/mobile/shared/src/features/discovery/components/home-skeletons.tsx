import { StyleSheet, View } from "react-native";

import { HEADER_CONTROL, HEADER_HEIGHT } from "@/components/header";
import { Skeleton } from "@/components/skeleton";
import { colors, radius, space } from "@/theme";

import { listPadding } from "./list-gap";
import { CARD_BUTTON, CARD_PAD, CARD_PHOTO } from "./place-card";

// Home's loading silhouettes (screens/home-view.tsx).

/** The filter bar's silhouette: three equal capsules in Home's 56 band. */
export function KindSkeleton() {
  return (
    <View style={styles.kinds} testID="kind-skeleton">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} style={styles.kind} />
      ))}
    </View>
  );
}

/** Four rows, block for block, so nothing moves when the places land. */
export function RowsSkeleton() {
  return (
    <View style={styles.list} testID="home-skeleton">
      {Array.from({ length: 4 }, (_, i) => (
        <View key={i} style={[styles.row, i > 0 && styles.rowGap]}>
          <View style={styles.top}>
            <Skeleton style={styles.photo} />
            <View style={styles.info}>
              <Skeleton style={[styles.bar16, { width: "80%" }]} />
              <Skeleton style={[styles.bar12, { width: "60%" }]} />
              <Skeleton style={[styles.bar12, { width: "50%" }]} />
              <Skeleton style={[styles.bar12, { width: "70%" }]} />
            </View>
          </View>
          <View style={styles.buttons}>
            <Skeleton style={styles.round} />
            <Skeleton style={styles.round} />
            <Skeleton style={styles.button} />
            <Skeleton style={styles.button} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // The card list's own 8 edge and gap (MESITA-7638), so nothing moves when the places land.
  list: listPadding,
  kinds: {
    flexDirection: "row",
    gap: 8,
    height: HEADER_HEIGHT,
    alignItems: "center",
    paddingHorizontal: 8,
    backgroundColor: colors.paper,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  kind: { flex: 1, height: HEADER_CONTROL, borderRadius: radius.full },
  row: { overflow: "hidden", backgroundColor: colors.paper, borderRadius: radius["2xl"] },
  rowGap: { marginTop: space.sm },
  top: { height: CARD_PHOTO.list, flexDirection: "row" },
  photo: { flex: 1, height: "100%", borderRadius: 0 },
  info: { flex: 1, justifyContent: "center", gap: space.sm, padding: space.md },
  bar16: { height: 16 },
  bar12: { height: 12 },
  buttons: { flexDirection: "row", gap: space.sm, padding: CARD_PAD, borderTopWidth: 1, borderColor: colors.hairline },
  round: { width: CARD_BUTTON, height: CARD_BUTTON, borderRadius: radius.full },
  button: { flex: 1, height: CARD_BUTTON, borderRadius: radius.full },
});
