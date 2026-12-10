import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { space } from "@/theme";

/** Every Business page's header (the web's PageHeader at phone width,
 *  MESITA-6550/6551): the title and the one line under it stand alone, and
 *  the page's buttons wrap in a row under them. */
export function PageHead({ title, sub, right }: { title: string; sub?: string | null; right?: ReactNode }) {
  return (
    <View style={styles.head}>
      <View style={styles.words}>
        <Text role="title" accessibilityRole="header">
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
  );
}

const styles = StyleSheet.create({
  head: { gap: space.md },
  words: { gap: space.xs },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
});
