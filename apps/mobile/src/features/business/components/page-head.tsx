import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { PaletteProvider } from "@/components/palette";
import { Text } from "@/components/text";
import { bandColors, businessColors as colors, space } from "@/theme";

/** Every Business page's header (the web's PageHeader at phone width,
 *  MESITA-6782): a wine band across the whole page with the page's name and
 *  one line; the page's buttons wrap in a row under them, white on wine. Its
 *  negative margins undo the page's own padding (16 at the sides, 24 above). */
export function PageHead({ title, sub, right }: { title: string; sub?: string | null; right?: ReactNode }) {
  return (
    <PaletteProvider value={bandColors}>
      <View style={styles.band}>
        <View style={styles.words}>
          <Text role="bandTitle" accessibilityRole="header">
            {title}
          </Text>
          {sub ? (
            <Text role="small" tone="muted">
              {sub}
            </Text>
          ) : null}
        </View>
        {right ? <View style={styles.actions}>{right}</View> : null}
      </View>
    </PaletteProvider>
  );
}

const styles = StyleSheet.create({
  band: { gap: space.lg, marginHorizontal: -space.lg, marginTop: -space.xl, paddingHorizontal: space.lg, paddingTop: space.xl, paddingBottom: 20, backgroundColor: colors.wine },
  words: { gap: 6 },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
});
