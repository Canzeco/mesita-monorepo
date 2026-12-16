import { Pressable, StyleSheet, View } from "react-native";

import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, text } from "@/theme";

// The lines above and under Home's list (screens/home-screen.tsx).

/** A failed pull keeps the old list; this line says so (MESITA-5170). */
export function RefreshFailed() {
  const t = useT();
  return (
    <Text style={styles.refreshFailed} testID="refresh-failed">
      {t("home.catalog.refreshFailed")}
    </Text>
  );
}

/** The next batch's room (MESITA-5289) with the web's ring in it (MESITA-5351). */
export function Sentinel() {
  const t = useT();
  return (
    <View style={styles.sentinel}>
      <Spinner size="md" label={t("home.catalog.loadingMore")} />
    </View>
  );
}

/** A failed next page: the list stays, and a tap asks for that page again. */
export function MoreFailed({ onPress }: { onPress: () => void }) {
  const t = useT();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      testID="more-failed"
      style={({ pressed }) => [styles.sentinel, pressed && pressedStyle]}
    >
      <Text role="label" tone="muted">
        {t("home.social.moreFailed")}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  refreshFailed: {
    ...text.body,
    color: colors.muted,
    textAlign: "center",
    paddingBottom: 8,
  },
  // Room for the next batch (MESITA-5289, the web's aspect-[4/1] sentinel):
  // half a place card under the last row while places are left.
  sentinel: { aspectRatio: 4, alignItems: "center", justifyContent: "center" },
});
