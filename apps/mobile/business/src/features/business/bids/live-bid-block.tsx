import { Pressable, StyleSheet, View } from "react-native";

import { GuestAvatar, StatusBox } from "@/components/badges";
import { Text } from "@/components/text";
import { clockLabel, pctLabel } from "@/features/pay";
import { moneyLabel } from "@/generated/shared/lib/money";
import { businessColors as colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { guestName, type PlaceBid } from "./api";

// ONE LIVE BID ON A PHONE (MESITA-6782, the web's BidsPanel block below xl):
// the guest and how many places compete; the clock and its wine bar; Guest
// pays · Bonus, falling (wine) · You receive now (green) · You owe
// (red); then Accept across the card. An editor sees it greyed with "Only
// the owner can accept." (MESITA-6771): the clock still runs, so they can
// call the owner.

const money = (c: number, cur: string) => moneyLabel(c, cur.toUpperCase());

type FigureInk = "ink" | "business" | "statusGreenInk" | "statusRedInk";

function Figure({ label, value, sub, ink = "ink" }: { label: string; value: string; sub: string; ink?: FigureInk }) {
  return (
    <View style={styles.figure} accessible accessibilityLabel={`${label}: ${value}, ${sub}`}>
      <Text role="voucherNote" tone="muted">
        {label}
      </Text>
      <Text role="bidFigure" tone={ink} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text role="voucherNote" tone="muted" style={styles.num}>
        {sub}
      </Text>
    </View>
  );
}

export function LiveBidBlock({
  bid,
  secondsLeft,
  canAccept,
  busy,
  t,
  onAccept,
  onOpen,
}: {
  bid: PlaceBid;
  secondsLeft: number;
  canAccept: boolean;
  /** Another Accept is out: this one waits. */
  busy: boolean;
  t: BusinessT;
  onAccept: () => void;
  onOpen: () => void;
}) {
  const left = Math.floor(secondsLeft);
  const off = !canAccept || bid.fits === false || left <= 0 || busy;
  const whole = (Date.parse(bid.expires_at) - Date.parse(bid.created_at)) / 1000;
  const part = whole > 0 ? Math.min(100, Math.max(0, (secondsLeft / whole) * 100)) : 0;
  const lowest = bid.floor_bps !== null && bid.bonus_bps <= bid.floor_bps;
  return (
    <View style={styles.block}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Bid from ${guestName(bid.guest)}`} onPress={onOpen} style={({ pressed }) => [styles.top, pressed && pressedStyle]}>
        <GuestAvatar photo={bid.guest.private ? null : bid.guest.avatar_url} size={48} />
        <View style={styles.who}>
          <Text role="strong" numberOfLines={1} tone={bid.guest.private ? "muted" : "ink"}>
            {guestName(bid.guest)}
          </Text>
          <StatusBox status={{ label: t("bids.competing", { count: bid.places_count }), tone: "amber" }} />
        </View>
      </Pressable>

      <View style={styles.clock}>
        {left > 0 ? (
          <Text role="bidClock" accessibilityRole="timer" accessibilityLabel={t("bids.clockLabel", { time: clockLabel(left) })}>
            {clockLabel(left)}
          </Text>
        ) : (
          <Text role="strong" tone="muted">
            {t("bids.timeUp")}
          </Text>
        )}
        <View style={styles.track} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <View style={[styles.bar, { width: `${part}%` }]} />
        </View>
      </View>

      <View style={styles.figures}>
        <Figure label="Guest pays" value={money(bid.amount_cents, bid.currency)} sub={t("bids.upFront")} />
        <Figure label="Bonus, falling" value={pctLabel(bid.bonus_bps)} sub={`${money(bid.bonus_cents, bid.currency)} · ${t(lowest ? "bids.lowest" : "bids.falling")}`} ink="business" />
        <Figure label="You receive now" value={money(bid.place_cents, bid.currency)} sub={t((bid.fee_cents ?? 0) > 0 ? "bids.afterFee" : "bids.afterNoFee")} ink="statusGreenInk" />
        <Figure label="You owe" value={money(bid.credit_cents, bid.currency)} sub={t("bids.fromMenu")} ink="statusRedInk" />
      </View>

      <View style={styles.act}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Accept ${guestName(bid.guest)}'s bid of ${money(bid.amount_cents, bid.currency)}`}
          accessibilityHint={canAccept ? undefined : t("bids.ownerOnly")}
          accessibilityState={{ disabled: off }}
          disabled={off}
          onPress={onAccept}
          style={({ pressed }) => [styles.accept, pressed && pressedStyle, off && styles.off]}
        >
          <Text role="strong" tone="onBusiness">
            Accept
          </Text>
        </Pressable>
        {!canAccept ? (
          <Text role="caption" tone="muted" style={styles.bold}>
            {t("bids.ownerOnly")}
          </Text>
        ) : bid.fits === false ? (
          <Text role="caption" tone="statusRedInk" style={styles.bold}>
            {t("bids.notEnough")}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 20, paddingHorizontal: space.lg, paddingVertical: 22, borderTopWidth: 1, borderTopColor: colors.hairline },
  top: { flexDirection: "row", alignItems: "center", gap: space.md },
  who: { flex: 1, minWidth: 0, alignItems: "flex-start", gap: space.xs },
  clock: { gap: space.sm },
  track: { height: 6, borderRadius: radius.full, overflow: "hidden", backgroundColor: colors.clockTrack },
  bar: { height: "100%", borderRadius: radius.full, backgroundColor: colors.wine },
  figures: { flexDirection: "row", flexWrap: "wrap", rowGap: 20 },
  figure: { width: "50%", gap: 6, paddingRight: space.md },
  act: { gap: 6 },
  accept: { height: 56, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.business },
  off: { opacity: disabledOpacity },
  num: { fontVariant: ["tabular-nums"] },
  bold: { fontWeight: "700" },
});
