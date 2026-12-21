import { useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { creditsHelp } from "@/generated/shared/lib/credits-help";
import { moneyLabel } from "@/generated/shared/lib/money";
import { bonusAfterSec, bonusWaitSec, bonusWaitSpan } from "@/generated/shared/lib/offers";
import type { VoucherCatalogLine, VoucherKey } from "@/generated/shared/place-detail";
import { usePlaceT } from "@/lib/i18n/place-catalog";
import { useLocale, useT } from "@/lib/i18n/useT";
import { colors, radius, shadow, space } from "@/theme";

// HOW PREPAY WORKS (the web's PrepayHowItWorks in vouchers.tsx, MESITA-5254,
// MESITA-6373): the quiet (i) button under the rows opens a window: the
// title and a close, a selector of this place's offers (the middle one
// first), the lead, the in-person box (MESITA-5302), then the steps with
// the picked offer's own numbers: pay, get what you paid, wait, get the
// bonus. The wait is the server's own bonus_after_sec for that offer, never
// a typed "3 hours" (MESITA-5994).

type Offer = { key: VoucherKey; short: string };

export function HowItWorks({ offers, catalog, currency }: { offers: Offer[]; catalog: Partial<Record<VoucherKey, VoucherCatalogLine>>; currency: string }) {
  const t = useT();
  const pt = usePlaceT();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<VoucherKey | null>(null);
  const shown = offers.filter((offer) => catalog[offer.key]);
  const offer = shown.find((x) => x.key === picked) ?? shown[Math.floor((shown.length - 1) / 2)];
  const line = offer ? catalog[offer.key] : undefined;
  if (!offer || !line) return null;
  const pay = moneyLabel(line.price_cents, currency);
  const get = moneyLabel(line.credit_cents, currency);
  const bonus = moneyLabel(line.bonus_cents, currency);
  const percent = line.price_cents > 0 ? `+${Math.round((line.bonus_cents * 100) / line.price_cents)}%` : "…";
  const wait = bonusWaitSpan(bonusAfterSec(line), locale);
  const hasBonus = line.bonus_cents > 0;
  const waits = hasBonus && bonusWaitSec(bonusAfterSec(line)) > 0;
  const help = creditsHelp(locale);
  const scenes: { art: ReactNode; title: string; text: string }[] = [
    {
      art: (
        <>
          <View style={styles.payTile}>
            <Text role="label" tone="onPay" style={styles.tight}>{offer.short}</Text>
            <Text role="figure" tone="onPay" style={styles.tight}>{percent}</Text>
          </View>
          <Text role="title" style={styles.bold}>{pt("payOnly", { pay })}</Text>
        </>
      ),
      title: pt("payOnly", { pay }),
      text: pt("prepayStepPay"),
    },
    { art: <ArtCredit amount={pay} />, title: pt("wordGet", { pay }), text: pt("prepayStepGet") },
  ];
  if (waits) scenes.push({ art: <ArtClock text={wait} />, title: pt("prepaySceneWait", { wait }), text: pt("prepayStepWait") });
  if (hasBonus) scenes.push({ art: <ArtCredit amount={get} />, title: pt("wordGetMore", { bonus }), text: pt("prepayStepBonus", { get, pay }) });
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={styles.open} testID="offers-how">
        <Icon name="info" size={18} strokeWidth={2.25} color={colors.muted} />
        <Text role="label" tone="muted">{pt("wordHowItWorks")}</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.scrim}>
          <Pressable accessibilityRole="button" accessibilityLabel={t("app.label.close")} style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
          <View accessibilityViewIsModal style={styles.card}>
            <View style={styles.head}>
              <Text role="strong" accessibilityRole="header">{pt("prepayHowTitle")}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={t("app.label.close")} onPress={() => setOpen(false)} style={styles.close}>
                <Icon name="x" size={24} strokeWidth={2.25} />
              </Pressable>
            </View>
            {shown.length > 1 ? (
              <View accessibilityRole="tablist" style={styles.menu}>
                {shown.map((x) => {
                  const on = x.key === offer.key;
                  return (
                    <Pressable key={x.key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setPicked(x.key)} style={[styles.pick, on && styles.pickOn]}>
                      <Text role="label" tone={on ? "page" : "ink"} numberOfLines={1}>{x.short}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            <ScrollView contentContainerStyle={styles.body}>
              <Text role="sheetBody">{pt("prepayHowLead")}</Text>
              {/* IN PERSON ONLY, SAID FIRST (MESITA-5302). */}
              <View style={styles.inPerson} testID="offers-in-person">
                <View style={styles.inPersonMark}>
                  <Icon name="store" size={20} strokeWidth={2.25} color={colors.page} />
                </View>
                <View style={styles.inPersonWords}>
                  <Text role="strong" style={styles.tight}>{help.inPerson.title}</Text>
                  <Text role="quote">{help.inPerson.text}</Text>
                </View>
              </View>
              <View style={styles.scenes}>
                {scenes.map((scene, i) => (
                  <View key={scene.title}>
                    <View style={styles.art} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                      {scene.art}
                    </View>
                    <View style={styles.sceneHead}>
                      <View style={styles.number}>
                        <Text role="button" tone="page">{String(i + 1)}</Text>
                      </View>
                      <Text role="heading" style={styles.sceneTitle}>{scene.title}</Text>
                    </View>
                    <Text role="sheetBody" tone="muted" style={styles.sceneText}>{scene.text}</Text>
                  </View>
                ))}
              </View>
              <Text role="prose" tone="muted" style={styles.note}>{pt("prepayHowNote")}</Text>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

/** The guest's credit here: the Wallet's black card. */
function ArtCredit({ amount }: { amount: string }) {
  const t = useT();
  return (
    <View style={styles.creditCard}>
      <View style={styles.creditTop}>
        <Text role="small" tone="page">{t("app.label.credits")}</Text>
        <Icon name="wallet" size={16} strokeWidth={2.25} color={colors.page} />
      </View>
      <Text role="figure" tone="page" style={styles.bold}>{amount}</Text>
    </View>
  );
}

function ArtClock({ text }: { text: string }) {
  return (
    <View style={styles.clock}>
      <View style={styles.clockFace}>
        <Icon name="clock" size={28} strokeWidth={2} />
      </View>
      <Text role="label">{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // The quiet button: muted 14pt semibold, an 18pt (i), centred under the list.
  open: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 44, paddingHorizontal: space.xs, alignSelf: "center" },
  scrim: { flex: 1, backgroundColor: colors.menuScrim, alignItems: "center", justifyContent: "center", padding: space.lg },
  card: { width: "100%", maxWidth: 448, maxHeight: "100%", backgroundColor: colors.paper, borderRadius: radius["2xl"], overflow: "hidden", boxShadow: shadow.xl },
  head: { height: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: space.lg, paddingRight: space.sm, borderBottomWidth: 1, borderColor: colors.border },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  menu: { flexDirection: "row", gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm, borderBottomWidth: 1, borderColor: colors.border },
  pick: { flex: 1, minWidth: 0, height: 44, borderRadius: radius.xl, alignItems: "center", justifyContent: "center", paddingHorizontal: space.xs, backgroundColor: colors.fill },
  pickOn: { backgroundColor: colors.ink },
  body: { padding: space.lg, gap: space.md },
  inPerson: { flexDirection: "row", alignItems: "flex-start", gap: space.md, padding: space.lg, borderRadius: radius["2xl"], backgroundColor: colors.fill },
  inPersonMark: { width: 40, height: 40, borderRadius: radius.full, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  inPersonWords: { flex: 1, minWidth: 0, gap: 2 },
  scenes: { marginTop: space.xs, gap: space.xl },
  // A scene's drawing: 128pt, green-50, rounded-2xl.
  art: { height: 128, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.md, paddingHorizontal: space.md, borderRadius: radius["2xl"], backgroundColor: colors.greenTint, overflow: "hidden" },
  sceneHead: { marginTop: space.md, flexDirection: "row", alignItems: "center", gap: space.sm },
  sceneTitle: { flexShrink: 1 },
  number: { width: 24, height: 24, borderRadius: radius.full, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  sceneText: { marginTop: space.xs },
  note: { marginTop: space.md, paddingTop: space.lg, borderTopWidth: 1, borderColor: colors.border },
  payTile: { width: 88, height: 88, borderRadius: radius["2xl"], backgroundColor: colors.pay, alignItems: "center", justifyContent: "center", gap: space.xs, boxShadow: shadow.sm },
  tight: { lineHeight: undefined },
  bold: { fontWeight: "700" },
  creditCard: { width: 160, height: 88, borderRadius: radius["2xl"], backgroundColor: colors.ink, paddingHorizontal: space.lg, paddingVertical: space.md, justifyContent: "space-between", boxShadow: shadow.sm },
  creditTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  clock: { alignItems: "center", gap: space.xs },
  clockFace: { width: 56, height: 56, borderRadius: radius.full, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center", boxShadow: shadow.sm },
});
