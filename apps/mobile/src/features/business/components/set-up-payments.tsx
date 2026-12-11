import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";

// THE MONEY PAGES' LOCK (MESITA-6729, the web's SetUpPaymentsPanel): until
// payments are on (Stripe charges and the Credit Account is signed), Visits,
// Vouchers, Bids, Gifts, Card payments and Payouts show none of the page,
// only this one panel, the same on each, opening Payments. Display only:
// every money door still asks the server.

export function SetUpPayments({ t, onOpen }: { t: BusinessT; onOpen: () => void }) {
  return (
    <View style={styles.wrap}>
      <View style={styles.card}>
        <View style={styles.badge}>
          <Icon name="lock" size={22} strokeWidth={2.5} />
        </View>
        <View style={styles.words}>
          <Text role="title" style={styles.center}>
            {t("monitor.lockedTitle")}
          </Text>
          <Text tone="muted" style={styles.center}>
            {t("monitor.lockedBody")}
          </Text>
        </View>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t("monitor.lockedCta")}
          onPress={onOpen}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <Text role="button" style={styles.onInk}>
            {t("monitor.lockedCta")}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, padding: space.lg, paddingTop: space.xl, backgroundColor: colors.page },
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
  button: { height: 44, justifyContent: "center", paddingHorizontal: space.xl, borderRadius: radius.full, backgroundColor: colors.ink },
  onInk: { color: colors.onInk },
  pressed: { opacity: 0.85 },
});
