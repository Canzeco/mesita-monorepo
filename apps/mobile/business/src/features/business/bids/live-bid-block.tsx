import { Pressable, StyleSheet, View } from "react-native";

import { GuestAvatar } from "@/components/badges";
import { Text } from "@/components/text";
import { openExternal } from "@/lib/open-external";
import { businessColors as colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { bidMoney as money, clockLabel, guestName, pctLabel, sizeKey, type PlaceBid } from "./api";

// ONE LIVE BID ON A PHONE (MESITA-6782, the web's LiveBids block; the fixed
// bid, MESITA-7662): the guest and "Small Bid · +30% bonus" (blue), and under
// them who they are to this place (MESITA-7776, the web's BidWho:
// Instagram · Visits here · Spent here, always the three, only for those who can accept); the clock
// and its wine bar; Guest pays · You receive now (green) · You owe (red) ·
// Bid limit after this; "Sent to N places: the first to accept gets it. If
// you do nothing it closes by itself."; then Not now and Accept. A viewer
// sees both greyed with "Viewers can't accept.": the clock still runs, so
// they can call the owner.

type FigureInk = "ink" | "business" | "statusGreenInk" | "statusRedInk";

function Figure({ label, value, sub, ink = "ink" }: { label: string; value: string; sub?: string; ink?: FigureInk }) {
  return (
    <View style={styles.figure} accessible accessibilityLabel={sub ? `${label}: ${value}, ${sub}` : `${label}: ${value}`}>
      <Text role="voucherNote" tone="muted">
        {label}
      </Text>
      <Text role="bidFigure" tone={ink} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {sub ? (
        <Text role="voucherNote" tone="muted" style={styles.num}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
}

/** Who is bidding (MESITA-7776, the web's BidWho), on every live bid for
 *  those who can accept: Instagram, then one line with the bills the guest
 *  paid here and their total. Each of the three always says something: the
 *  server's value, or a word for why there is none. "Private": Show my profile
 *  off, or the guest's privacy is Private. "None": no Instagram to show, no
 *  bill paid here. "Not available": the read failed. */
function Who({ bid, canAccept, t }: { bid: PlaceBid; canAccept: boolean; t: BusinessT }) {
  if (!canAccept) return null;
  // `shown`: a guest whose facts the server sent; null, a Private one.
  const shown = bid.guest.private || bid.guest.facts_private === true ? null : bid.guest;
  const handle = shown?.instagram ?? null;
  const said = (v: number | null | undefined, show: (n: number) => string) =>
    !shown ? t("bids.label.whoPrivate") : typeof v !== "number" ? t("bids.label.whoUnavailable") : v > 0 ? show(v) : t("bids.label.whoNone");
  const noHandle = !shown ? t("bids.label.whoPrivate") : shown.facts_private === null ? t("bids.label.whoUnavailable") : t("bids.label.whoNone");
  return (
    <View style={styles.whoFacts}>
      {handle ? (
        <Text role="voucherNote" tone="muted" numberOfLines={1} style={styles.link} accessibilityRole="link" onPress={() => void openExternal(`https://www.instagram.com/${encodeURIComponent(handle)}/`)}>
          @{handle}
        </Text>
      ) : (
        <Text role="voucherNote" tone="muted">
          {`${t("bids.label.instagram")}: ${noHandle}`}
        </Text>
      )}
      <Text role="voucherNote" tone="muted" style={styles.num}>
        {`${t("bids.label.visitsHere")}: ${said(shown?.visits, (n) => n.toLocaleString("en-US"))} · ${t("bids.label.spentHere")}: ${said(shown?.spent_cents, (n) => money(n, bid.currency))}`}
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
  onDecline,
  onOpen,
}: {
  bid: PlaceBid;
  secondsLeft: number;
  canAccept: boolean;
  /** Another answer is out: this one waits. */
  busy: boolean;
  t: BusinessT;
  onAccept: () => void;
  /** Not now: final for this place on this bid, with no window. */
  onDecline: () => void;
  onOpen: () => void;
}) {
  const left = Math.floor(secondsLeft);
  const noAnswer = !canAccept || left <= 0 || busy;
  const off = noAnswer || bid.fits === false;
  const whole = (Date.parse(bid.expires_at) - Date.parse(bid.created_at)) / 1000;
  const part = whole > 0 ? Math.min(100, Math.max(0, (secondsLeft / whole) * 100)) : 0;
  return (
    <View style={styles.block}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Bid from ${guestName(bid.guest)}`} onPress={onOpen} style={({ pressed }) => [styles.top, pressed && pressedStyle]}>
        <GuestAvatar photo={bid.guest.private ? null : bid.guest.avatar_url} size={48} />
        <View style={styles.who}>
          <Text role="strong" numberOfLines={1} tone={bid.guest.private ? "muted" : "ink"}>
            {guestName(bid.guest)}
          </Text>
          <Text role="small" tone="bidInk" style={styles.bold}>
            {t("bids.sizeBonus", { size: t(sizeKey(bid.size)), pct: pctLabel(bid.bonus_bps) })}
          </Text>
        </View>
      </Pressable>

      <Who bid={bid} canAccept={canAccept} t={t} />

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
        <Figure label="You receive now" value={money(bid.place_cents, bid.currency)} sub={t((bid.fee_cents ?? 0) > 0 ? "bids.afterFee" : "bids.afterNoFee")} ink="statusGreenInk" />
        <Figure label="You owe" value={money(bid.credit_cents, bid.currency)} sub={t("bids.foodHere")} ink="statusRedInk" />
        {bid.bids_left_after !== null && bid.size ? (
          <Figure label={t("bids.leftAfter")} value={t(bid.size === "small" ? "bids.leftSmall" : "bids.leftBig", { count: bid.bids_left_after })} />
        ) : null}
      </View>

      <Text role="voucherNote" tone="muted">
        {t("bids.sentTo", { count: bid.places_count })} {t("bids.closesItself")}
      </Text>

      <View style={styles.act}>
        <View style={styles.answers}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Not now"
            accessibilityHint={canAccept ? undefined : t("bids.ownerOnly")}
            accessibilityState={{ disabled: noAnswer }}
            disabled={noAnswer}
            onPress={onDecline}
            style={({ pressed }) => [styles.answer, styles.notNow, pressed && pressedStyle, noAnswer && styles.off]}
          >
            <Text role="strong">Not now</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Accept ${guestName(bid.guest)}'s bid of ${money(bid.amount_cents, bid.currency)}`}
            accessibilityHint={canAccept ? undefined : t("bids.ownerOnly")}
            accessibilityState={{ disabled: off }}
            disabled={off}
            onPress={onAccept}
            style={({ pressed }) => [styles.answer, styles.accept, pressed && pressedStyle, off && styles.off]}
          >
            <Text role="strong" tone="onBusiness">
              Accept
            </Text>
          </Pressable>
        </View>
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
  answers: { flexDirection: "row", gap: space.md },
  answer: { height: 56, alignItems: "center", justifyContent: "center", borderRadius: radius.full },
  notNow: { flex: 1, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  accept: { flex: 2, backgroundColor: colors.business },
  off: { opacity: disabledOpacity },
  num: { fontVariant: ["tabular-nums"] },
  bold: { fontWeight: "700" },
  whoFacts: { alignItems: "flex-start", gap: space.xs },
  link: { textDecorationLine: "underline" },
});
