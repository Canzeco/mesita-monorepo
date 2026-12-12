import { Pressable, StyleSheet, View } from "react-native";

import { moneyLabel } from "@/generated/shared/lib/money";
import { Skeleton } from "@/components/skeleton";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space, weight } from "@/theme";

import { billOfferWords } from "../bill-offer";
import { cardShort } from "../method";
import type { BillOfferState } from "../use-bill-offer";

/** PREPAY INSIDE PAY BILL (MESITA-5145): the one optional box between the
 *  quote and Pay, drawn from useBillOffer's state. */
export function BillBox({ offer, place }: { offer: BillOfferState; place: string }) {
  const t = useT();
  const { view, currency } = offer;
  if (view.show === "none") return null;
  // Holds the box's space while the place's offer loads.
  if (view.show === "loading") return <Skeleton style={styles.skeleton} />;
  if (view.show === "line") return <Text role="small" tone="danger" testID="bill-offer-line">{view.line}</Text>;
  if (view.show === "processing") {
    return (
      <View style={styles.box} testID="bill-offer">
        <View style={styles.processing}>
          <Spinner />
          <Text role="small">{t("pay.offer.confirmingBank")}</Text>
        </View>
        {view.line ? <Text role="small" tone="danger">{view.line}</Text> : null}
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: !view.canStop }} disabled={!view.canStop} onPress={offer.payInstead}>
          <Text role="small" tone={view.canStop ? "ink" : "muted"} style={styles.link}>Pay by card instead</Text>
        </Pressable>
      </View>
    );
  }
  if (view.show === "bought") {
    return (
      <View style={styles.box} testID="bill-offer">
        <Text role="small">{`✓ Credits bought · ${moneyLabel(view.partCents, currency)} applied to this bill`}</Text>
        {view.line ? <Text role="small" tone="muted">{view.line}</Text> : null}
      </View>
    );
  }
  const words = billOfferWords(view.offer, currency, place);
  return (
    <View style={styles.box} testID="bill-offer">
      <Text role="small" style={styles.heading}>{words.heading}</Text>
      <Text role="small">{words.pays}</Text>
      <Text role="small">{words.stays}</Text>
      <Text role="caption" tone="muted">{words.bonusWhen}</Text>
      <Text role="caption" tone="muted">{t("pay.offer.chargedTo", { card: cardShort(view.card) })}</Text>
      {view.line ? <Text role="small" tone="danger">{view.line}</Text> : null}
      <View style={styles.buttons}>
        <Pressable accessibilityRole="button" accessibilityLabel={words.button} onPress={offer.buy} style={({ pressed }) => [styles.outline, pressed && styles.pressed]}>
          <Text role="label">{words.button}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={offer.notNow} hitSlop={8}>
          <Text role="small" tone="muted" style={styles.link}>Not now</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, padding: space.md, gap: space.xs },
  heading: { fontWeight: weight.semibold },
  skeleton: { height: 132, borderRadius: radius.xl },
  processing: { flexDirection: "row", alignItems: "center", gap: space.sm },
  buttons: { flexDirection: "row", alignItems: "center", gap: space.md, marginTop: space.xs },
  // Prepay's green outline: Pay stays the only filled button on the screen.
  outline: { flex: 1, minHeight: 44, borderRadius: radius.lg, borderWidth: 2, borderColor: colors.pay, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  link: { textDecorationLine: "underline" },
  pressed: { opacity: 0.8 },
});
