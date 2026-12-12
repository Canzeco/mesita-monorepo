import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { colors, radius, space } from "@/theme";

/** One question of Reserve or Move your table: a white box, its title, a quiet
 *  fact at the right. */
export function Box({ title, aside, line, children }: { title?: string; aside?: string | null; line?: string | null; children?: ReactNode }) {
  return (
    <View style={styles.box}>
      {title ? (
        <View style={styles.head}>
          <Text role="payLine" accessibilityRole="header" style={styles.title}>{title}</Text>
          {aside ? <Text role="small" tone="muted">{aside}</Text> : null}
        </View>
      ) : null}
      {line ? <Text role="small" tone="muted">{line}</Text> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.xl, backgroundColor: colors.paper },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  title: { flexShrink: 1 },
});
