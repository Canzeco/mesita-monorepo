import { Fragment } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";

import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { pctLabel } from "@/features/pay";
import { moneyLabel } from "@/generated/shared/lib/money";
import { colors, disabledOpacity, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { guestFirst, type PlaceBid } from "./api";
import { BidPie } from "./bid-pie";
import { acceptStyle } from "./live-bid-block";

// ACCEPT A BID ON A PHONE (MESITA-6544, the web's bids/AcceptDialog): the
// question, the falling bonus, the pie with You receive MX$1,000 now (green),
// Mesita's fee MX$100, billed monthly, and You owe the guest MX$1,410 in food
// (red) (MESITA-6768), the sentence with its two bold amounts, then Accept. Every
// figure is the server's. The press never repeats itself: while it is out
// the sheet cannot close, and a lost answer reads the list, not a failure.

/** The bonus lands this many hours after Accept (BID_BONUS_WAIT_SEC). */
const BONUS_HOURS = 1;

export type AcceptState =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "processing"; message: string }
  | { kind: "refused"; message: string }
  | { kind: "unknown" };

const money = (c: number, cur: string) => moneyLabel(c, cur.toUpperCase());

/** "<b>…</b>" in a catalog sentence, drawn bold. */
function Bold({ text, tone }: { text: string; tone?: "statusGreenInk" }) {
  const parts = text.split(/<b>|<\/b>/);
  return (
    <Text role="body" tone={tone}>
      {parts.map((p, i) => (
        <Fragment key={i}>{i % 2 === 1 ? <Text role="body" tone={tone} style={styles.bold}>{p}</Text> : p}</Fragment>
      ))}
    </Text>
  );
}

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
          <View style={styles.flex}>
            <Text role="title" accessibilityRole="header">
              {t("bids.acceptTitle", { name: guestFirst(bid.guest) })}
            </Text>
            <Text role="small" tone="muted">
              {t("bids.bonusFalling", { pct: pctLabel(bid.bonus_bps) })}
            </Text>
          </View>
        </View>
        <View style={styles.deal}>
          <BidPie
            cashCents={bid.amount_cents}
            creditCents={bid.credit_cents}
            currency={cur}
            size={140}
            label={t("bids.pieLabel", { credit: money(bid.credit_cents, cur), amount: money(bid.amount_cents, cur), bonus: money(bid.bonus_cents, cur) })}
          />
          <View style={styles.lines}>
            <Bold text={t("bids.youReceiveNow", { amount: money(bid.amount_cents, cur) })} tone="statusGreenInk" />
            <Text role="small" tone="muted" style={styles.num}>
              {t("bids.feeMonthly", { amount: money(bid.fee_cents, cur) })}
            </Text>
            <Text role="strong" tone="statusRedInk" style={styles.num}>
              {t("bids.youOweFood", { amount: money(bid.credit_cents, cur) })}
            </Text>
          </View>
        </View>
        <Bold
          text={t("bids.acceptSentence", {
            count: BONUS_HOURS,
            amount: money(bid.amount_cents, cur),
            credit: money(bid.credit_cents, cur),
            bonus: money(bid.bonus_cents, cur),
            fee: money(bid.fee_cents, cur),
          })}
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
          <Pressable
            accessibilityRole="button"
            disabled={submitting}
            onPress={close}
            style={({ pressed }) => [styles.cancel, (pressed || submitting) && styles.dim]}
          >
            <Text role="button">Not now</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: blocked, busy }}
            disabled={blocked}
            onPress={onAccept}
            style={({ pressed }) => [styles.accept, (pressed || blocked) && styles.dim]}
          >
            {submitting ? <ActivityIndicator color={colors.onBusiness} /> : <Text role="button" tone="onBusiness">{`Accept at ${pctLabel(bid.bonus_bps)}`}</Text>}
          </Pressable>
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.lg },
  head: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  flex: { flex: 1, minWidth: 0 },
  deal: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 20 },
  lines: { flex: 1, minWidth: 140, gap: space.sm },
  num: { fontVariant: ["tabular-nums"] },
  bold: { fontWeight: "700" },
  processing: { backgroundColor: colors.statusBlue, borderRadius: radius.lg, paddingHorizontal: space.md, paddingVertical: space.sm, overflow: "hidden" },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: space.md },
  cancel: { minHeight: 44, justifyContent: "center", paddingHorizontal: 20, borderRadius: radius.full, backgroundColor: colors.fill },
  accept: { minHeight: 44, minWidth: 96, alignItems: "center", justifyContent: "center", paddingHorizontal: 20, borderRadius: radius.full, ...acceptStyle },
  dim: { opacity: disabledOpacity },
});
