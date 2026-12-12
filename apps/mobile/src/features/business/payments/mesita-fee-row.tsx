// The Mesita fee row (MESITA-6648), the phone's twin of web-business
// payments/MesitaFeeRow: Mesita's 10% on the bids a place accepts, charged to
// the place's card once a month. The fee in the owner's words, the card, one
// pill and one button (Add card / Change card). An unpaid charge pauses the
// place's bids; adding a card tries it again at once. The card page is
// Stripe Checkout (setup mode); when its browser closes, the row stores the
// newest card (business-fee-card-sync), whether it came back or was closed.

import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { openCheckout, webReturnUrl } from "@/lib/web-return";
import { businessColors as colors, disabledOpacity, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { type PlaceBidFee, startFeeCardSetup, syncFeeCard } from "./api";
import { attempt } from "./rules";

/** "Visa •••• 4242"; the brand alone, or null with no card. */
export function cardLabel(card: PlaceBidFee["card"]): string | null {
  if (!card) return null;
  const brand = card.brand ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1) : "Card";
  return card.last4 ? `${brand} •••• ${card.last4}` : brand;
}

/** The row's grey line, as on web: what is owed, or why bids are paused. */
export function feeLine(fee: PlaceBidFee): { key: string; amount?: number; red: boolean } {
  if (fee.open?.status === "no_card") return { key: "offers.feeNoCard", amount: fee.open.amount_cents, red: true };
  if (fee.open?.status === "failed") return { key: "offers.feeFailed", amount: fee.open.amount_cents, red: true };
  if (fee.owed_cents > 0) return { key: "offers.feeOwed", amount: fee.owed_cents, red: false };
  return { key: "offers.feeAbout", red: false };
}

export function MesitaFeeRow({
  placeId,
  initial,
  canEdit,
  t,
  lng,
  onError,
}: {
  placeId: string;
  initial: PlaceBidFee;
  canEdit: boolean;
  t: BusinessT;
  lng: string;
  onError: (message: string) => void;
}) {
  const [fee, setFee] = useState(initial);
  const [busy, setBusy] = useState<"open" | "sync" | null>(null);

  async function addCard() {
    setBusy("open");
    try {
      const path = `/business/place/${placeId}/payments`;
      const r = await attempt(startFeeCardSetup(placeId, webReturnUrl(path)));
      if (!r.ok) return onError(r.error);
      await openCheckout(r.data, path);
      setBusy("sync");
      const s = await attempt(syncFeeCard(placeId));
      if (s.ok) setFee(s.data);
      else onError(s.error);
    } finally {
      setBusy(null);
    }
  }

  const line = feeLine(fee);
  const card = cardLabel(fee.card);
  const paid = fee.last_paid
    ? t("offers.feeLastPaid", {
      amount: moneyLabel(fee.last_paid.amount_cents, fee.currency),
      date: new Date(fee.last_paid.paid_at).toLocaleDateString(lng, { day: "numeric", month: "short" }),
    })
    : null;
  const pill = fee.paused
    ? { label: "Bids paused", tone: "red" as const }
    : card
    ? { label: "Card on file", tone: "green" as const }
    : { label: "No card", tone: "grey" as const };
  const quiet = !!card && !fee.paused;

  return (
    <>
      <View style={styles.head}>
        <View style={styles.mark}>
          <Icon name="card" size={22} />
        </View>
        <View style={styles.flex}>
          <Text role="strong" accessibilityRole="header">
            Mesita fee
          </Text>
          <Text role="small" tone={line.red ? "danger" : "muted"}>
            {busy === "sync"
              ? t("offers.feeSaving")
              : t(line.key, line.amount === undefined ? {} : { amount: moneyLabel(line.amount, fee.currency) })}
          </Text>
          {card || paid ? (
            <Text role="small" tone="muted">
              {[card, paid].filter(Boolean).join(" · ")}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={styles.controls}>
        <StatusBox status={pill} />
        {canEdit ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy: busy !== null, disabled: busy !== null }}
            disabled={busy !== null}
            onPress={() => void addCard()}
            style={({ pressed }) => [styles.action, quiet && styles.quiet, (pressed || busy !== null) && styles.dim]}
          >
            <Text role="button" tone={quiet ? undefined : "onBusiness"}>
              {busy === "open" ? "Opening…" : card ? "Change card" : "Add card"}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  mark: { width: 40, height: 40, borderRadius: radius.xl, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
  flex: { flex: 1, minWidth: 0 },
  controls: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.md },
  action: { height: 36, justifyContent: "center", paddingHorizontal: space.lg, borderRadius: radius.full, backgroundColor: colors.business },
  quiet: { backgroundColor: colors.fill },
  dim: { opacity: disabledOpacity },
});
