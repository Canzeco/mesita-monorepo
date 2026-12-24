import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { PaletteProvider } from "@/components/palette";
import { Text } from "@/components/text";
import { bandColors, businessColors as colors, space } from "@/theme";

import { SubPageBar, type SubPages } from "./sub-page-bar";

/** Every Business page's header (the web's PageHeader at phone width,
 *  MESITA-6782): a wine band across the whole page with the page's name and
 *  one line; the page's buttons share a row under them, in the bar's own grey and
 *  shape (HeadButton, MESITA-7763); and,
 *  inside the same band, the page's sub-pages in one bar (MESITA-7676: a
 *  select under the band before). With a bar the line is last, under it, and
 *  is the open sub-page's own (MESITA-7690): always one line, cut short when
 *  it does not fit, so the band is as tall on every sub-page. A page with no
 *  sub-pages has no bar and its line under its name. Its negative margins
 *  undo the page's own padding (16 at the sides, 24 above). */
export function PageHead<T extends string = string>({ title, sub, right, subPages }: { title: string; sub?: string | null; right?: ReactNode; subPages?: SubPages<T> | null }) {
  const line = subPages ? (subPages.items.find((p) => p.key === subPages.value)?.line ?? sub ?? "") : null;
  return (
    <PaletteProvider value={bandColors}>
      <View style={styles.band}>
        <View style={styles.words}>
          <Text role="bandTitle" accessibilityRole="header">
            {title}
          </Text>
          {sub && !subPages ? (
            <Text role="small" tone="muted">
              {sub}
            </Text>
          ) : null}
        </View>
        {right ? <View style={styles.actions}>{right}</View> : null}
        {subPages ? (
          <View style={styles.sub}>
            <SubPageBar {...subPages} />
            <Text role="small" tone="muted" numberOfLines={1}>
              {line}
            </Text>
          </View>
        ) : null}
      </View>
    </PaletteProvider>
  );
}

const styles = StyleSheet.create({
  band: { gap: space.lg, marginHorizontal: -space.lg, marginTop: -space.xl, paddingHorizontal: space.lg, paddingTop: space.xl, paddingBottom: 20, backgroundColor: colors.wine },
  words: { gap: 6 },
  sub: { gap: space.md },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
});
