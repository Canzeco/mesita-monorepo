import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { space } from "@/theme";

/** Every Business page's header (the web's PageHeader): the title, the one
 *  line under it, and the page's own action on the right. */
export function PageHead({ title, sub, right }: { title: string; sub?: string | null; right?: ReactNode }) {
  return (
    <View style={styles.row}>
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
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  words: { flex: 1, gap: space.xs },
});
