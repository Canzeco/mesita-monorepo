import { StyleSheet, View } from "react-native";

import { HEADER_CONTROL } from "@/components/header";
import { Skeleton } from "@/components/skeleton";
import { colors, radius, shadow, space } from "@/theme";

import { PAGE_INSET, RAIL_BOTTOM } from "../search-map";
import { SearchCardSkeleton } from "./search-card";

/** Search while it loads: the green veil, the bar, the chip placeholders, two skeleton cards. */
export function SearchLoading({ width, insetTop }: { width: number; insetTop: number }) {
  const page = width - PAGE_INSET;
  return (
    <View style={styles.page} testID="search-loading">
      <View style={[styles.chrome, styles.loadingChrome, { paddingTop: insetTop + 12 }]}>
        <View style={styles.barBlock} />
        <View style={styles.chipsBlock}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} style={styles.chipPulse} />
          ))}
        </View>
      </View>
      <View style={styles.rail}>
        <View style={styles.pages}>
          {[0, 1].map((i) => (
            <View key={i} style={[styles.pageBox, { width: page }]}>
              <SearchCardSkeleton width={page - 6} />
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.mapWait },
  chrome: { position: "absolute", top: 0, left: 0, right: 0 },
  // The chips' row sits 4 + 8 under the bar, as the real one.
  loadingChrome: { paddingHorizontal: 12, gap: 4 },
  rail: { position: "absolute", left: 0, right: 0, bottom: RAIL_BOTTOM },
  pages: { flexDirection: "row", paddingLeft: PAGE_INSET / 2, alignItems: "flex-end", overflow: "hidden" },
  pageBox: { paddingHorizontal: space.xs },
  barBlock: { height: 48, borderRadius: radius.full, backgroundColor: colors.paper, boxShadow: shadow.float },
  chipsBlock: { flexDirection: "row", gap: 8, paddingVertical: 8 },
  chipPulse: { flex: 1, height: HEADER_CONTROL, borderRadius: radius.full, backgroundColor: colors.paper, boxShadow: shadow.float },
});
