import { StyleSheet, View } from "react-native";

import { GuestAvatar, StatusBox } from "@/components/badges";
import { DetailSheet } from "@/components/detail-sheet";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { businessColors as colors, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { when } from "../monitor/model";
import { accountLines } from "../monitor/row-account";
import { answerKey, BID_TIMEZONE, bidBox, guestFirst, pctLabel, sizeKey, type PlaceBid } from "./api";
import { BidPie } from "./bid-pie";

// THE BID TICKET, BUSINESS SIDE, ON A PHONE (MESITA-6544, the web's
// bids/BidTicket): "Bid from Ana" and its status box; what this place
// answered (Not now, or the guest's card declined here, MESITA-7662); The
// deal (the pie, Size · Guest paid · Bonus · You owe Ana in red · You
// receive in green);
// What happened, the server's timeline. No "credit used" line (decision on
// MESITA-6544: a spend is tied to a payment, not to the bid's purchase).

const STEP_KEY = { sent: "bids.stepSent", accepted: "bids.stepAccepted", bonus: "bids.stepBonus", ended: "bids.stepEnded" } as const;
const money = (c: number, cur: string) => moneyLabel(c, cur.toUpperCase());

export function BidTicketSheet({ bid, secondsLeft, t, lng, onClose }: { bid: PlaceBid; secondsLeft: number | null; t: BusinessT; lng: string; onClose: () => void }) {
  const cur = bid.currency;
  const name = guestFirst(bid.guest);
  const box = bidBox(bid.status, secondsLeft);
  // MESITA-6766: what happened to the money after the win, under the badge.
  // MESITA-7662: a bid this place passed on, or whose card was declined here,
  // is closed for it whatever its status says.
  const passed = bid.your_answer === "not_now" || bid.your_answer === "card_declined" ? answerKey(bid.your_answer) : null;
  const note = bid.status === "refunded" ? t("bids.refundedNote") : bid.status === "disputed" ? t("bids.disputedNote") : passed ? t(passed) : null;
  return (
    <DetailSheet
      open
      onClose={onClose}
      face={<GuestAvatar photo={bid.guest.private ? null : bid.guest.avatar_url} size={40} />}
      title={`Bid from ${name}`}
      badge={box ? <StatusBox status={{ label: box.label, tone: box.tone }} /> : null}
      sub={when(bid.created_at, BID_TIMEZONE, lng)}
      id={bid.id.slice(0, 8)}
    >
      {note ? (
        <Text role="small" tone="muted">
          {note}
        </Text>
      ) : null}
      <View accessibilityLabel="The deal" style={styles.section}>
        <Text role="label" accessibilityRole="header">
          The deal
        </Text>
        <View style={styles.deal}>
          <BidPie
            placeCents={bid.place_cents}
            creditCents={bid.credit_cents}
            currency={cur}
            size={120}
            label={t("bids.pieLabel", { credit: money(bid.credit_cents, cur), cash: money(bid.place_cents, cur), give: money(bid.give_cents, cur) })}
          />
          <View style={styles.lines}>
            {bid.size ? <Line label="Size" value={t(sizeKey(bid.size))} /> : null}
            <Line label="Guest paid" value={money(bid.amount_cents, cur)} />
            <Line label="Bonus" value={`${money(bid.bonus_cents, cur)} · +${pctLabel(bid.bonus_bps)}`} />
            <Line label={t("bids.creditOwe", { name })} value={money(bid.credit_cents, cur)} ink="statusRedInk" />
            <Line label="You receive" value={money(bid.place_cents, cur)} ink="statusGreenInk" top />
          </View>
        </View>
      </View>
      <View accessibilityLabel="What happened" style={[styles.section, styles.ruled]}>
        <Text role="label" accessibilityRole="header">
          What happened
        </Text>
        {bid.timeline.map((s) => (
          <View key={s.key} style={styles.row}>
            <Text role="small" tone="muted">
              {t(STEP_KEY[s.key])}
            </Text>
            <Text role="small" style={styles.num}>
              {when(s.at, BID_TIMEZONE, lng)}
            </Text>
          </View>
        ))}
        {accountLines(bid.account).map((l) => (
          <View key={l.label} style={[styles.row, l.rule && styles.ruled]}>
            <Text role="small" tone="muted">
              {l.label}
            </Text>
            <Text role="small" tone="muted" style={styles.value}>
              {l.value}
            </Text>
          </View>
        ))}
      </View>
    </DetailSheet>
  );
}

function Line({ label, value, ink, top = false }: { label: string; value: string; ink?: "statusRedInk" | "statusGreenInk"; top?: boolean }) {
  return (
    <View style={[styles.row, top && styles.ruled]}>
      <Text role="small" tone="muted" style={styles.flex}>
        {label}
      </Text>
      <Text role="small" tone={ink ?? "ink"} style={[styles.num, ink && styles.bold]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.sm },
  ruled: { paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  deal: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 20 },
  lines: { flex: 1, minWidth: 180 },
  row: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: space.lg, paddingVertical: 6 },
  flex: { flex: 1, minWidth: 0 },
  num: { fontVariant: ["tabular-nums"] },
  bold: { fontWeight: "700" },
  value: { flexShrink: 1, textAlign: "right" },
});
