import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { businessColors as colors, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";

// THE LOCK (MESITA-7102, the web's SetUpPaymentsPanel): until the place turns
// payments on for the first time, the pages in PAYMENTS_LOCKED_TABS show this
// one panel, opening Commerce. Display only: every money door still asks the
// server. Commerce's Sell view shows it too, with its own body (MESITA-7587,
// the web's `body`), opening Account.

export function SetUpPayments({ t, onOpen, body }: { t: BusinessT; onOpen: () => void; body?: string }) {
  return (
      <View style={styles.card}>
        <View style={styles.badge}>
          <Icon name="lock" size={22} strokeWidth={2.5} />
        </View>
        <View style={styles.words}>
          <Text role="strong" style={styles.center}>
            {t("monitor.lockedTitle")}
          </Text>
          <Text role="small" tone="muted" style={styles.center}>
            {body ?? t("monitor.lockedBody")}
          </Text>
        </View>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t("monitor.lockedCta")}
          onPress={onOpen}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <Text role="label" tone="onBusiness">
            {t("monitor.lockedCta")}
          </Text>
        </Pressable>
      </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: "center",
    gap: space.lg,
    paddingHorizontal: space.xl,
    paddingVertical: 48,
    borderRadius: radius["2xl"],
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
  },
  badge: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.fill },
  words: { gap: 6, maxWidth: 420 },
  center: { textAlign: "center" },
  button: { height: 44, justifyContent: "center", paddingHorizontal: 20, borderRadius: radius.full, backgroundColor: colors.business },
  pressed: { opacity: 0.85 },
});
