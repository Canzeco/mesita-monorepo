import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { colors, radius, space } from "@/theme";

/** ONE SECTION OF THE LOCATION PAGE (MESITA-6940, Pato: "make sections more
 *  modular"): a white card on the page's grey, its title, and at its right a
 *  pill naming the lenses this kind of choice gives (a city: Places · Social,
 *  MESITA-6938; a point the same while `SPLIT_POINT_BAR` is false, else
 *  Nearby · Popular · Social). */
export function LocationCard({ title, lens, children }: { title: string; lens: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text role="strong" accessibilityRole="header" numberOfLines={1} style={styles.title}>
          {title}
        </Text>
        <View style={styles.pill}>
          <Text role="tag" tone="lensPillInk" numberOfLines={1}>
            {lens}
          </Text>
        </View>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], padding: space.md, gap: space.sm },
  head: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.xs, paddingBottom: space.xs },
  title: { flex: 1, minWidth: 0 },
  pill: { height: 24, paddingHorizontal: space.sm, justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.lensPill },
});
