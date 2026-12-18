import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { businessColors as colors, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

/** A Monitor list's next page: "Older", "Loading…" while it reads, and the
 *  failure sentence above it. */
export function OlderButton({ loading, error, onPress }: { loading: boolean; error?: string | null; onPress: () => void }) {
  const t = useT();
  return (
    <View>
      {error ? (
        <View style={styles.error} accessibilityRole="alert">
          <Text role="small" tone="danger">
            {error}
          </Text>
        </View>
      ) : null}
      <Pressable accessibilityRole="button" disabled={loading} onPress={onPress} style={styles.row}>
        <Text role="label" tone="muted">
          {loading ? t("app.label.loading") : t("app.label.older")}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 44, alignItems: "center", justifyContent: "center", borderTopWidth: 1, borderTopColor: colors.border },
  error: { marginHorizontal: space.lg, marginBottom: space.sm, padding: space.md, borderRadius: 12, backgroundColor: colors.dangerSoft },
});
