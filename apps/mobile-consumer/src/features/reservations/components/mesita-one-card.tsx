import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import type { GuestPlanView } from "../reserve-plan";

// THE MESITA ONE CARD (MESITA-6289, the web's ProOffer), shared by Me › Plan
// and the reserve flow's Mesita One step: a pink band with the name and the
// server's price a month, one row per perk, then the action the caller
// needs (`children`). The reservations-a-month row shows only when Mesita
// One is the guest's own plan: consumer-plan-get sends the guest's own cap,
// never Mesita One's.

export function MesitaOneCard({ view, children }: { view: GuestPlanView; children?: ReactNode }) {
  const t = useT();
  const current = view.plan === "premium";
  const perks: [string, string, boolean][] = [
    ...(current && view.cap > 0 ? [[String(view.cap), t("me.plan.reservationsPerMonthRest", { count: view.cap }), false] as [string, string, boolean]] : []),
    [t("me.plan.soon.prepayBig"), t("me.plan.soon.prepayRest"), true],
    [t("me.plan.soon.mcpBig"), t("me.plan.soon.mcpRest"), true],
  ];
  return (
    <View style={styles.card}>
      <View style={styles.band}>
        <View style={[styles.words, styles.titleRow]}>
          <Text role="heading" tone="onInk" accessibilityRole="header">Mesita One</Text>
          {current ? (
            <View style={styles.currentPill}>
              <Text role="meta" tone="onInk">{t("me.plan.currentMark")}</Text>
            </View>
          ) : null}
        </View>
        {view.price_cents > 0 ? (
          <Text role="heading" tone="onInk">
            {`${moneyLabel(view.price_cents, view.currency || "USD")} `}
            <Text role="caption" tone="onInkSoft">{t("me.plan.aMonth")}</Text>
          </Text>
        ) : null}
      </View>
      <View style={styles.body}>
        <View style={styles.perks}>
          {perks.map(([big, rest, soon], i) => (
            <View key={big} style={[styles.perk, i > 0 && styles.perkLine]}>
              <Text role="small" style={styles.words}>
                <Text role="strong" tone="mesitaOne">{big}</Text>
                {` ${rest}`}
              </Text>
              {soon ? (
                <View style={styles.soon}>
                  <Text role="meta" tone="muted">{t("me.plan.soon.mark")}</Text>
                </View>
              ) : null}
            </View>
          ))}
        </View>
        {children}
      </View>
    </View>
  );
}

/** A Free guest's action: Upgrade to Mesita One, with the true terms under it. */
export function UpgradeAction({ busy, onUpgrade }: { busy: boolean; onUpgrade: () => void }) {
  const t = useT();
  return (
    <View style={styles.action}>
      <Button label={t("me.plan.upgrade")} busy={busy} onPress={onUpgrade} testID="plan-upgrade" />
      <Text role="caption" tone="muted" style={styles.center}>{t("me.plan.billed")}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius["2xl"], overflow: "hidden", backgroundColor: colors.paper },
  band: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, paddingHorizontal: space.lg, paddingVertical: 14, backgroundColor: colors.mesitaOne },
  body: { padding: space.lg, gap: space.md },
  perks: { backgroundColor: colors.fill, borderRadius: radius.xl },
  perk: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 48, paddingHorizontal: 12, paddingVertical: 10 },
  perkLine: { borderTopWidth: 1, borderTopColor: colors.border },
  words: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  // The web's white Current pill on the pink band (white/15 here).
  currentPill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.full, backgroundColor: colors.onPhotoTint },
  // The web's quiet Soon pill: paper on the perks' grey.
  soon: { paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.full, backgroundColor: colors.paper },
  action: { gap: space.sm },
  center: { textAlign: "center" },
});
