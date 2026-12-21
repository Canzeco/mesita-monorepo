import { StyleSheet, View } from "react-native";

import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { colors, radius, shadow, space } from "@/theme";

import { PAGE_INSET, RAIL_BOTTOM } from "../search-map";
import { SearchCardSkeleton } from "./search-card";
import { useT } from "@/lib/i18n/useT";

/** The deleted web guest app's search/loading.tsx: the green veil, the bar, the chip placeholders, two skeleton cards. */
export function SearchLoading({ width, insetTop }: { width: number; insetTop: number }) {
  const t = useT();
  const page = width - PAGE_INSET;
  return (
    <View style={styles.page} testID="search-loading">
      <View style={[styles.chrome, styles.loadingChrome, { paddingTop: insetTop + 12 }]}>
        <View style={styles.barBlock} />
        <View style={styles.chipsBlock}>
          {[t("app.label.menu"), t("home.label.all"), t("home.label.coffee"), t("home.label.breakfast"), t("home.label.brunch"), t("home.label.bakery")].map((w) => (
            // The real chip's own width: an invisible copy over a white pulse.
            <View key={w} style={styles.chipBlock}>
              <Skeleton style={styles.chipPulse} />
              <View style={styles.chipCopy}>
                <View style={styles.chipMarkSpace} />
                <Text role="label" style={styles.invisible}>
                  {w}
                </Text>
              </View>
            </View>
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
  chipsBlock: { flexDirection: "row", gap: 8, overflow: "hidden", paddingVertical: 8 },
  chipBlock: { height: 32, borderRadius: radius.full, boxShadow: shadow.float },
  chipPulse: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, borderRadius: radius.full, backgroundColor: colors.paper },
  chipCopy: { height: 32, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: space.md },
  chipMarkSpace: { width: 16, height: 16 },
  invisible: { opacity: 0 },
});
