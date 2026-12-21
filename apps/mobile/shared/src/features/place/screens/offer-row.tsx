import { useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { usePlaceT } from "@/lib/i18n/place-catalog";
import { useLocale, useT } from "@/lib/i18n/useT";
import { TEN_MIN, useTenMinuteClock } from "@/lib/ten-minute-clock";
import { colors, pressedSoft, radius, space, tileHeight } from "@/theme";
import { mesitaRowState } from "@/generated/shared/lib/mesita-row";
import { creditsRow } from "@/generated/shared/lib/credits-row";
import { DEFAULT_CURRENCY } from "@/generated/shared/lib/money";
import { offersLabel, type OfferSlide } from "@/generated/shared/lib/offers";
import { reserveTimes } from "@/generated/shared/lib/reserve-times";
import type { PlaceDetail } from "@/generated/shared/place-detail";

// THE MESITA ROW (the web's MesitaActions in ProfileActions.tsx, MESITA-6357):
// Credits as its own long row with credit here (lib/credits-row.ts words), then Reserve · Buy
// Credits · Bid Credits (MESITA-6566; Reserve · Offers until then). Nothing
// moves (MESITA-6568); the row reads the ten-minute clock for the next
// Reserve times and the Credits bonus time, so the screen around it never
// redraws on the tick.


export function OfferRow({
  place,
  loading,
  table,
  onReserve,
  onOffers,
  onCredits,
  onBid,
  onPayBill,
}: {
  place: PlaceDetail;
  /** The first money read is out: Offers says "…" and does nothing. */
  loading: boolean;
  table: { when: string; confirmed: boolean; label: string } | null;
  onReserve: () => void;
  onOffers: () => void;
  onCredits: () => void;
  /** Bid Credits (MESITA-6566): the Bid screen. */
  onBid: () => void;
  /** Pay Bill (MESITA-7157), where the place takes it; null draws none. */
  onPayBill: (() => void) | null;
}) {
  const t = useT();
  const pt = usePlaceT();
  const clock = useTenMinuteClock();
  const locale = useLocale();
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
  // An offers-only place draws Offers alone, full width (MESITA-5021); Offers
  // still draws when Off, so a reservations-only place says it has none.
  const reserveLive = table !== null || row.reserve.works;
  const offersLive = row.offers.works || row.offers.loading;
  // Bid Credits only where the place read's `bids` is true (MESITA-6568):
  // nowhere while bids are coming soon; only Pay shows it (MESITA-7101).
  const bidLive = place.bids === true;
  // The table's day and time too, while the button has the row to itself
  // (Pato, 2026-12-17, MESITA-7256); beside others, and on cards, its state alone.
  const alone = !offersLive && !bidLive && !onPayBill;
  // The bonus time on the device's clock, read again every ten minutes.
  const credits = creditsRow(place.money?.balance, place.money?.currency || place.currency || DEFAULT_CURRENCY, clock * TEN_MIN);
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
      {/* RESERVE · BUY CREDITS · BID CREDITS (MESITA-6566, the web's
          MesitaActions since MESITA-6565): solid buttons, equal parts of the
          row. Reserve only where the place takes bookings; with a live table
          here it says the table's state in one word and opens its ticket
          (Pato, MESITA-7157); Buy Credits only while vouchers sell;
          Bid Credits only where the place read's `bids` is true (the `bids`
          flag on and the place taking bids, MESITA-6568), to the Bid screen.
          Pay Bill only where the place takes bills (MESITA-7157). With none of
          the four there is no row. */}
      {reserveLive || offersLive || bidLive || onPayBill ? (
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
        {offersLive ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={row.offers.loading ? t("place.spoken.offersLoading") : offersLabel(place.name, row.offers.slides, locale)}
            onPress={row.offers.works ? onOffers : undefined}
            style={({ pressed }) => [styles.button, styles.buyButton, pressed && pressedSoft]}
          >
            <Icon strokeWidth={2.25} name="tag" size={18} color={colors.onPrepay} />
            <Text role="button" style={{ color: colors.onPrepay }} numberOfLines={1}>{t("app.label.buyCredits")}</Text>
          </Pressable>
        ) : null}
        {onPayBill ? (
          <Pressable accessibilityRole="button" onPress={onPayBill} style={({ pressed }) => [styles.button, styles.payButton, pressed && pressedSoft]}>
            <Icon strokeWidth={2.25} name="qr" size={18} color={colors.onPayBill} />
            <Text role="button" tone="onPayBill" numberOfLines={1}>{t("pay.payBill")}</Text>
          </Pressable>
        ) : null}
        {bidLive ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={pt("wordBidSpoken")}
            onPress={onBid}
            style={({ pressed }) => [styles.button, styles.bidButton, pressed && pressedSoft]}
          >
            <Icon strokeWidth={2.25} name="hand-coins" size={18} color={colors.onBid} />
            <Text role="button" style={{ color: colors.onBid }} numberOfLines={1}>{pt("wordBidCredits")}</Text>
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
  reserveButton: { backgroundColor: colors.reserve },
  buyButton: { backgroundColor: colors.prepay },
  payButton: { backgroundColor: colors.payBill },
  bidButton: { backgroundColor: colors.bid },
  // The Credits row: pink edge to edge, the glyph then the words (MESITA-6380).
  creditsRow: { backgroundColor: colors.credits, alignItems: "center", paddingHorizontal: space.md, gap: space.md },
  creditsWords: { flex: 1, minWidth: 0, justifyContent: "center", gap: 2 },
});
