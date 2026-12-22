import { useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { usePlaceT } from "@/lib/i18n/place-catalog";
import { useLocale, useT } from "@/lib/i18n/useT";
import { TEN_MIN, useTenMinuteClock } from "@/lib/ten-minute-clock";
import { colors, pressedSoft, radius, space, text, tileHeight, weight } from "@/theme";
import { mesitaRowState } from "@/generated/shared/lib/mesita-row";
import { creditsRow } from "@/generated/shared/lib/credits-row";
import { DEFAULT_CURRENCY } from "@/generated/shared/lib/money";
import { bestVoucherPct, bonusPctWords, type OfferSlide } from "@/generated/shared/lib/offers";
import { reserveTimes } from "@/generated/shared/lib/reserve-times";
import type { PlaceDetail } from "@/generated/shared/place-detail";
import { capabilityOn } from "@/generated/shared/capabilities";

// THE MESITA ROW (the web's MesitaActions in ProfileActions.tsx, MESITA-6357):
// Credits as its own long row with credit here (lib/credits-row.ts words), then
// Reserve, black, with Pay Bill beside it where the place takes bills, and
// directly under them the two bonus buttons, "+20% Buy Bonus" green with dark
// words and "+50% Bid Bonus" blue with white words (MESITA-7673, Pato
// 2026-12-22; Reserve · Buy Credits · Bid Credits until MESITA-7659). Nothing
// moves (MESITA-6568); the row reads the ten-minute clock for the next
// Reserve times and the Credits bonus time, so the screen around it never
// redraws on the tick.


export function OfferRow({
  place,
  loading,
  table: heldTable,
  onReserve,
  onOffers,
  onCredits,
  onBid,
  onPayBill: payBillDoor,
}: {
  place: PlaceDetail;
  /** The first money read is out: Offers says "…" and does nothing. */
  loading: boolean;
  table: { when: string; confirmed: boolean; label: string } | null;
  onReserve: () => void;
  onOffers: () => void;
  onCredits: () => void;
  /** Bid Bonus (MESITA-6566, MESITA-7659): the Bid screen. */
  onBid: () => void;
  /** Pay Bill (MESITA-7157), where the place takes it; null draws none. */
  onPayBill: (() => void) | null;
}) {
  const t = useT();
  const pt = usePlaceT();
  const clock = useTenMinuteClock();
  const locale = useLocale();
  // MESITA-7700: Reservations or Payments off, nothing of it is drawn here: a
  // held table, the guest's credit and Pay Bill included. mesitaRowState
  // reads the same switches for Reserve and the bonuses.
  const paymentsOn = capabilityOn(place, "payments");
  const table = capabilityOn(place, "reservations") ? heldTable : null;
  const onPayBill = paymentsOn ? payBillDoor : null;
  const row = mesitaRowState(place, loading, locale);
  const times = useMemo<OfferSlide[]>(
    () =>
      row.reserve.works
        ? reserveTimes(place, clock * TEN_MIN).map((r) => ({
            key: `${r.day}-${r.time}`,
            lead: r.day,
            pill: r.time,
            pillShort: r.time,
            short: "",
            spoken: `${r.day} ${r.time}`,
            section: null,
            tone: "",
          }))
        : [],
    [place, clock, row.reserve.works],
  );
  const reserveLive = table !== null || row.reserve.works;
  // BUY BONUS: the highest bonus among the vouchers on sale here. BID BONUS:
  // the bonus a bid starts at, only where the place read's `bids` is true
  // (MESITA-6568). Neither, no strip.
  const buyPct = row.offers.works ? Math.max(bestVoucherPct(place.money), row.offers.slides[0]?.bonus ?? 0) : 0;
  const bidPct = paymentsOn && place.bids === true && typeof place.bid_pct === "number" && place.bid_pct > 0 ? Math.round(place.bid_pct) : 0;
  // The table's day and time too, while the button has the row to itself
  // (Pato, 2026-12-17, MESITA-7256); beside Pay Bill, and on cards, its state alone.
  const alone = !onPayBill;
  // The bonus time on the device's clock, read again every ten minutes.
  const credits = !paymentsOn ? null : creditsRow(place.money?.balance, place.money?.currency || place.currency || DEFAULT_CURRENCY, clock * TEN_MIN);
  const creditsHere = credits ? pt(credits.here.key, credits.here.values) : "";
  const creditsBonus = credits?.bonus ? pt(credits.bonus.key, credits.bonus.values) : null;

  return (
    <View style={styles.rows}>
      {credits ? (
        // A REASON TO COME BACK (the web's CreditsTile, MESITA-6380): "You
        // have MX$1,150 here", and "+MX$150 bonus ready at 21:30" under it
        // while a bonus is pending; the 52pt row in Mesita pink.
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("place.creditsLabel", { amount: [creditsHere, creditsBonus].filter(Boolean).join(". ") })}
          onPress={onCredits}
          style={({ pressed }) => [styles.tile, styles.creditsRow, pressed && pressedSoft]}
        >
          <Icon strokeWidth={2.25} name="wallet" size={18} color={colors.onInk} />
          <View style={styles.creditsWords}>
            <Text role="tileValue" tone="onInk" numberOfLines={1}>{creditsHere}</Text>
            {creditsBonus ? <Text role="button" tone="onInk" numberOfLines={1}>{creditsBonus}</Text> : null}
          </View>
        </Pressable>
      ) : null}
      {/* RESERVE, BLACK, only where the place takes bookings; with a live
          table here it says the table's state in one word and opens its
          ticket (Pato, MESITA-7157). Pay Bill beside it only where the place
          takes bills (MESITA-7157). With neither there is no row. */}
      {reserveLive || onPayBill ? (
      <View style={styles.split}>
        {reserveLive ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              table
                ? t("place.spoken.yourTable", { state: table.label, when: table.when })
                : times.length > 0
                  ? t("place.spoken.reserveFrom", { count: times.length, day: times[0].lead, time: times[0].pill })
                  : pt("wordReserveATable")
            }
            onPress={onReserve}
            style={({ pressed }) => [styles.button, styles.reserveButton, pressed && pressedSoft]}
          >
            <Icon strokeWidth={2.25} name={table?.confirmed ? "check" : "calendar-check"} size={18} color={colors.onInk} />
            <Text role="button" tone="onInk" numberOfLines={1}>
              {table ? (alone && table.when ? `${table.label} · ${table.when}` : table.label) : t("app.label.reserve")}
            </Text>
          </Pressable>
        ) : null}
        {onPayBill ? (
          <Pressable accessibilityRole="button" onPress={onPayBill} style={({ pressed }) => [styles.button, styles.payButton, pressed && pressedSoft]}>
            <Icon strokeWidth={2.25} name="qr" size={18} color={colors.onPayBill} />
            <Text role="button" tone="onPayBill" numberOfLines={1}>{t("pay.payBill")}</Text>
          </Pressable>
        ) : null}
      </View>
      ) : null}
      {/* THE BONUS BUTTONS, UNDER RESERVE (MESITA-7673, the web's
          MesitaActions): its height, corner and gap, a big percent and a
          smaller label on one baseline; halves, or one alone the full width. */}
      {buyPct > 0 || bidPct > 0 ? (
        <View style={styles.split} testID="bonus-row">
          {buyPct > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={pt("wordBuyBonusSpoken", { place: place.name, pct: buyPct })}
              onPress={onOffers}
              style={({ pressed }) => [styles.button, styles.bonus, styles.buyButton, pressed && pressedSoft]}
            >
              <Text numberOfLines={1} style={styles.bonusPct}>{bonusPctWords(buyPct)}</Text>
              <Text numberOfLines={1} style={styles.bonusWord}>{pt("wordBuyBonus")}</Text>
            </Pressable>
          ) : null}
          {bidPct > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={pt("wordBidBonusSpoken", { place: place.name, pct: bidPct })}
              onPress={onBid}
              style={({ pressed }) => [styles.button, styles.bonus, styles.bidButton, pressed && pressedSoft]}
            >
              <Text numberOfLines={1} style={[styles.bonusPct, styles.onBid]}>{bonusPctWords(bidPct)}</Text>
              <Text numberOfLines={1} style={[styles.bonusWord, styles.onBid]}>{pt("wordBidBonus")}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  rows: { gap: space.sm },
  split: { flexDirection: "row", gap: space.sm },
  // The Credits row's 52pt box: full width, the glyph beside the words.
  tile: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "stretch", backgroundColor: colors.tile, borderRadius: radius.lg, height: tileHeight, padding: space.xs, gap: space.xs },
  // The row's solid buttons (MESITA-6566): 52pt, the glyph beside the word.
  button: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, height: tileHeight, borderRadius: radius.lg, paddingHorizontal: space.xs },
  // Reserve is black (MESITA-7659), as on the cards.
  reserveButton: { backgroundColor: colors.ink },
  // A bonus button: the words on one baseline, each with the box's height
  // as its line.
  bonus: { alignItems: "baseline", gap: 6 },
  bonusPct: { ...text.xl, lineHeight: tileHeight, fontWeight: weight.bold, color: colors.onPrepay, fontVariant: ["tabular-nums"] },
  bonusWord: { ...text.sm, lineHeight: tileHeight, fontWeight: weight.bold, color: colors.onPrepay, flexShrink: 1 },
  onBid: { color: colors.onBid },
  buyButton: { backgroundColor: colors.prepay },
  payButton: { backgroundColor: colors.payBill },
  bidButton: { backgroundColor: colors.bid },
  // The Credits row: pink edge to edge, the glyph then the words (MESITA-6380).
  creditsRow: { backgroundColor: colors.credits, alignItems: "center", paddingHorizontal: space.md, gap: space.md },
  creditsWords: { flex: 1, minWidth: 0, justifyContent: "center", gap: 2 },
});
