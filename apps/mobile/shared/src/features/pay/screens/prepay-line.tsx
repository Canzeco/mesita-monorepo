import { type ReactNode, useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { buttonHeight, colors, pressedStyle, radius, space } from "@/theme";

import { billOfferWords } from "../bill-offer";
import { cardDots } from "../method";
import type { BillOfferState } from "../use-bill-offer";
import { Line } from "./bill-pieces";

/** PREPAY INSIDE PAY BILL (MESITA-5145), as one green line (MESITA-6786). Buy
 *  opens a sheet that says the price, the credits, the bonus and the card
 *  before anything is charged. Drawn from useBillOffer's state; `outsideCents`
 *  is what this bill still asks for. */
export function PrepayLine({ offer, place, outsideCents }: { offer: BillOfferState; place: string; outsideCents: number }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { view, currency } = offer;
  if (view.show === "none") return null;
  // Holds the line's space while the place's offer loads.
  if (view.show === "loading") return <Skeleton style={styles.skeleton} />;
  if (view.show === "line") {
    return (
      <View style={styles.plain} testID="bill-offer-line" accessibilityLiveRegion="polite">
        <Text role="label" tone="danger">{view.line}</Text>
      </View>
    );
  }
  if (view.show === "processing") {
    return (
      <View style={styles.plain} testID="bill-offer" accessibilityLiveRegion="polite">
        <View style={styles.row}>
          <Spinner />
          <Text role="payLine" style={styles.grow}>{t("pay.offer.confirmingBank")}</Text>
        </View>
        {view.line ? <Text role="label" tone="danger">{view.line}</Text> : null}
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: !view.canStop }} disabled={!view.canStop} onPress={offer.payInstead} style={styles.link}>
          <Text role="label" tone={view.canStop ? "ink" : "muted"}>{t("pay.label.payAtTableInstead")}</Text>
        </Pressable>
      </View>
    );
  }
  if (view.show === "bought") {
    return (
      <View style={styles.green} testID="bill-offer" accessibilityLiveRegion="polite">
        <View style={styles.grow}>
          <Text role="payLine" tone="onPrepaySoft">{t("pay.offer.bought", { amount: moneyLabel(view.partCents, currency) })}</Text>
          {view.line ? <Text role="small" tone="onPrepaySoft">{view.line}</Text> : null}
        </View>
      </View>
    );
  }
  const words = billOfferWords(view.offer, currency, place);
  const money = (cents: number) => moneyLabel(cents, currency);
  const { price_cents: price, bonus_cents: bonus, to_bill_cents: part, left_cents: stays } = view.offer;
  const percent = price > 0 ? Math.round((bonus * 100) / price) : 0;
  const title = bonus > 0 ? t("pay.bill.buyMore", { price: money(price), percent }) : words.button;
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${t("pay.bill.coversRest")}`} testID="bill-offer" onPress={() => setOpen(true)} style={({ pressed }) => [styles.green, pressed && pressedStyle]}>
        <View style={styles.grow}>
          <Text role="payLine" tone="onPrepaySoft">{title}</Text>
          <Text role="small" tone={view.line ? "danger" : "onPrepaySoft"}>{view.line ?? t("pay.bill.coversRest")}</Text>
        </View>
        <View style={styles.buy}>
          <Text role="paySmall" tone="onPay">{t("pay.bill.buy")}</Text>
        </View>
      </Pressable>
      <PrepaySheet open={open} title={title} onClose={() => setOpen(false)}>
        <Line label={t("pay.bill.youPay")} value={money(price)} />
        <Line bold label={t("pay.bill.youGet")} value={t("pay.code.inCredits", { amount: money(price + bonus) })} />
        <Line label={t("pay.bill.paysThisBill")} value={money(part)} />
        <Line label={t("pay.bill.leftOnBill")} value={money(Math.max(0, outsideCents - part))} />
        <Text role="small" tone="muted">{`${stays + bonus > 0 ? `${words.stays}. ` : ""}${words.bonusWhen}`}</Text>
        <Text role="small" tone="muted">{`${t("pay.offer.chargedTo", { card: cardDots(view.card) })}. ${t("pay.buy.spentInPerson")}`}</Text>
        {view.line ? <Text role="label" tone="danger" accessibilityLiveRegion="polite">{view.line}</Text> : null}
        <Pressable accessibilityRole="button" accessibilityLabel={words.button} onPress={offer.buy} style={({ pressed }) => [styles.go, pressed && pressedStyle]}>
          <Text role="payLine" tone="onPay">{words.button}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => { setOpen(false); offer.notNow(); }} style={styles.link}>
          <Text role="label">{t("pay.bill.notNow")}</Text>
        </Pressable>
      </PrepaySheet>
    </>
  );
}

/** A card from the bottom over the dimmed bill. */
function PrepaySheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.scrim}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]} accessibilityViewIsModal>
          <View style={styles.row}>
            <Text role="payTitle" accessibilityRole="header" style={styles.grow}>{title}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t("app.label.close")} onPress={onClose} style={({ pressed }) => [styles.close, pressed && pressedStyle]}>
              <Icon strokeWidth={2.25} name="x" size={20} />
            </Pressable>
          </View>
          {children}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  skeleton: { height: 64, borderRadius: radius.sm },
  plain: { gap: space.sm, borderRadius: radius.sm, paddingHorizontal: space.lg, paddingVertical: space.md, backgroundColor: colors.paper },
  green: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 64, borderRadius: radius.sm, paddingHorizontal: space.lg, paddingVertical: space.md, backgroundColor: colors.payLow },
  row: { flexDirection: "row", alignItems: "center", gap: space.md },
  grow: { flex: 1, minWidth: 0 },
  buy: { minHeight: buttonHeight.small, justifyContent: "center", paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.pay },
  scrim: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.scoreScrim },
  sheet: { gap: space.md, padding: space.lg, borderTopLeftRadius: radius.panel, borderTopRightRadius: radius.panel, backgroundColor: colors.paper },
  close: { width: 44, height: 44, borderRadius: radius.full, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  go: { minHeight: buttonHeight.main, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.pay, paddingHorizontal: space.lg },
  link: { minHeight: 44, alignItems: "center", justifyContent: "center" },
});
