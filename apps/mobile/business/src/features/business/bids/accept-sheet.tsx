import { StyleSheet, View } from "react-native";

import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { pctLabel } from "@/features/pay";
import { moneyLabel } from "@/generated/shared/lib/money";
import { businessColors as colors, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { Bold } from "../components/bold";
import { Pill } from "../components/pill";
import { guestFirst, type PlaceBid } from "./api";

// ACCEPT A BID ON A PHONE (MESITA-6782, the web's bids/AcceptDialog): the
// question and the falling bonus, what the place receives now (green) and
// owes (red), one sentence each, then Accept. Every figure is the
// server's. The press never repeats itself: while it is out the sheet cannot
// close, and a lost answer reads the list, not a failure.

/** The bonus lands this many hours after Accept (BID_BONUS_WAIT_SEC). */
const BONUS_HOURS = 1;

export type AcceptState =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "processing"; message: string }
  | { kind: "refused"; message: string }
  | { kind: "unknown" };

const money = (c: number, cur: string) => moneyLabel(c, cur.toUpperCase());

export function AcceptSheet({
  bid,
  secondsLeft,
  state,
  t,
  onAccept,
  onClose,
}: {
  bid: PlaceBid | null;
  secondsLeft: number;
  state: AcceptState;
  t: BusinessT;
  onAccept: () => void;
  onClose: () => void;
}) {
  const submitting = state.kind === "submitting";
  const close = () => {
    if (!submitting) onClose();
  };
  if (!bid) return <Sheet open={false} onClose={close}>{null}</Sheet>;
  const cur = bid.currency;
  const busy = submitting || state.kind === "processing" || state.kind === "unknown";
  const blocked = busy || bid.fits === false || secondsLeft <= 0;
  return (
    <Sheet open onClose={close}>
      <View style={styles.body}>
        <View style={styles.head}>
          <Text role="boxTitle" accessibilityRole="header">
            {t("bids.acceptTitle", { name: guestFirst(bid.guest) })}
          </Text>
          <Text role="small" tone="muted">
            {t(bid.floor_bps !== null && bid.bonus_bps <= bid.floor_bps ? "bids.bonusLowest" : "bids.bonusFalling", { pct: pctLabel(bid.bonus_bps) })}
          </Text>
        </View>
        <Bold tone="statusGreenInk" text={t((bid.fee_cents ?? 0) > 0 ? "bids.acceptGet" : "bids.acceptGetNoFee", { paid: money(bid.amount_cents, cur), cash: money(bid.place_cents, cur), fee: money(bid.fee_cents ?? 0, cur) })} />
        <Bold
          tone="statusRedInk"
          text={t("bids.acceptOwe", { count: BONUS_HOURS, credit: money(bid.credit_cents, cur), now: money(bid.amount_cents, cur), bonus: money(bid.bonus_cents, cur) })}
        />
        {bid.fits === false ? (
          <Text role="small" tone="statusRedInk" style={styles.bold}>
            {t("bids.notEnough")}
          </Text>
        ) : null}
        {state.kind === "processing" ? (
          <Text role="small" tone="statusBlueInk" accessibilityLiveRegion="polite" style={styles.processing}>
            {state.message || t("bids.processing")}
          </Text>
        ) : null}
        {state.kind === "unknown" ? (
          <Text role="small" tone="muted" accessibilityLiveRegion="polite">
            {t("bids.unknown")}
          </Text>
        ) : null}
        {state.kind === "refused" ? (
          <Text role="small" tone="statusRedInk" accessibilityLiveRegion="assertive">
            {state.message}
          </Text>
        ) : null}
        <View style={styles.actions}>
          <Pill head label="Not now" disabled={submitting} onPress={close} />
          <Pill head primary label={submitting ? "Accepting…" : `Accept at ${pctLabel(bid.bonus_bps)}`} disabled={blocked} onPress={onAccept} />
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.lg },
  head: { gap: 2 },
  bold: { fontWeight: "700" },
  processing: { backgroundColor: colors.statusBlue, borderRadius: radius.lg, paddingHorizontal: space.md, paddingVertical: space.sm, overflow: "hidden" },
  actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: space.sm },
});
