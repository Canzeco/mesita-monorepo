import { StyleSheet, View } from "react-native";

import { Skeleton } from "@/components/skeleton";
import { colors, radius, space } from "@/theme";

import { listPadding } from "./list-gap";

// Home's loading silhouettes (screens/home-screen.tsx).

/** The web's strip silhouette: seven 56-wide columns, a 44 circle over a 10 × 32 bar. */
export function StripSkeleton() {
  return (
    <View style={styles.strip} testID="strip-skeleton">
      {Array.from({ length: 7 }, (_, i) => (
        <View key={i} style={styles.stripColumn}>
          <Skeleton style={styles.stripCircle} />
          <Skeleton style={styles.stripName} />
        </View>
      ))}
    </View>
  );
}

/** The web's RowFallback: four rows, block for block, so nothing moves when the places land. */
export function RowsSkeleton() {
  return (
    <View style={styles.list} testID="home-skeleton">
      {Array.from({ length: 4 }, (_, i) => (
        <View key={i} style={[styles.row, i > 0 && styles.rowGap]}>
          <View style={styles.photo}>
            <View style={styles.square} />
            <Skeleton style={styles.photoFill} />
          </View>
          <View style={styles.info}>
            <Skeleton style={[styles.bar16, { width: "80%" }]} />
            <Skeleton style={[styles.bar12, { width: "50%" }]} />
            <Skeleton style={[styles.bar12, { width: "40%" }]} />
            <Skeleton style={[styles.bar12, { width: "60%" }]} />
            <View style={styles.bottom}>
              <Skeleton style={styles.button} />
              <View style={styles.pair}>
                <Skeleton style={[styles.button, styles.flex]} />
                <Skeleton style={[styles.button, styles.flex]} />
              </View>
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // The card list's own 16 edge and gap (MESITA-7638), so nothing moves when the places land.
  list: listPadding,
  strip: {
    flexDirection: "row",
    gap: 2,
    height: 84,
    alignItems: "center",
    paddingHorizontal: 8,
    overflow: "hidden",
    backgroundColor: colors.paper,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  stripColumn: { width: 56, alignItems: "center", gap: 2, paddingBottom: 4 },
  stripCircle: { width: 44, height: 44, borderRadius: radius.full },
  stripName: { width: 32, height: 10 },
  row: { flexDirection: "row" },
  rowGap: { marginTop: space.lg },
  photo: {
    flex: 1,
    overflow: "hidden",
    backgroundColor: colors.fill,
    borderTopLeftRadius: radius["2xl"],
    borderBottomLeftRadius: radius["2xl"],
  },
  square: { width: "100%", aspectRatio: 1 },
  photoFill: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 0,
  },
  info: {
    flex: 1,
    gap: 8,
    padding: 8,
    backgroundColor: colors.paper,
    borderWidth: 1,
    borderLeftWidth: 0,
    borderColor: colors.border,
    borderTopRightRadius: radius["2xl"],
    borderBottomRightRadius: radius["2xl"],
  },
  bar16: { height: 16 },
  bar12: { height: 12 },
  bottom: { marginTop: "auto", gap: 8 },
  pair: { flexDirection: "row", gap: 8 },
  button: { height: 32 },
});
