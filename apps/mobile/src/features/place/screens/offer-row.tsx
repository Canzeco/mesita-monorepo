import { useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { usePlaceT } from "@/lib/i18n/place-catalog";
import { useT } from "@/lib/i18n/useT";
import { TEN_MIN, useTenMinuteClock } from "@/lib/ten-minute-clock";
import { colors, pressedSoft, radius, shadow, space, tileHeight } from "@/theme";
import { mesitaRowState } from "@/generated/shared/lib/mesita-row";
import { creditsRow } from "@/generated/shared/lib/credits-row";
import { DEFAULT_CURRENCY } from "@/generated/shared/lib/money";
import { offersLabel, type OfferSlide } from "@/generated/shared/lib/offers";
import { reserveTimes } from "@/generated/shared/lib/reserve-times";
import type { PlaceDetail } from "@/generated/shared/place-detail";

// THE MESITA ROW (the web's MesitaActions in ProfileActions.tsx, MESITA-6357):
// Credits as its own long row with credit here (lib/credits-row.ts words), then Reserve · Buy
// Credits · Bid Credits (MESITA-6566; Reserve · Offers until then). The
// row owns its 1s beat, so the screen around it never redraws on the tick.


export function OfferRow({
  place,
  loading,
  table,
  onReserve,
  onOffers,
  onCredits,
  onBid,
}: {
  place: PlaceDetail;
  /** The first money read is out: Offers says "…" and does nothing. */
  loading: boolean;
  table: { when: string; confirmed: boolean } | null;
  onReserve: () => void;
  onOffers: () => void;
  onCredits: () => void;
  /** Bid Credits (MESITA-6566): the Bid screen. */
  onBid: () => void;
}) {
  const t = useT();
  const pt = usePlaceT();
  const clock = useTenMinuteClock();
  const row = mesitaRowState(place, loading);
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
  // The bonus time on the device's clock, read again every ten minutes.
  const credits = creditsRow(place.money?.balance, place.money?.currency || place.currency || DEFAULT_CURRENCY, clock * TEN_MIN);
  const creditsHere = credits ? pt(credits.here.key, credits.here.values) : "";
  const creditsBonus = credits?.bonus ? pt(credits.bonus.key, credits.bonus.values) : null;
  const tableParts = table ? table.when.split(" · ") : [];
  const tableSlide: OfferSlide | null = table
    ? { key: "table", lead: tableParts[0]?.split(" ")[0] ?? "", pill: tableParts[1] ?? tableParts[0] ?? "", pillShort: tableParts[1] ?? tableParts[0] ?? "", short: "", spoken: "", section: null, tone: "" }
    : null;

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
          row. Reserve only where the place takes bookings (or a table here:
          Booking/Booked and the time); Buy Credits only while vouchers sell;
          Bid Credits on every place, to the Bid screen. */}
      <View style={styles.split}>
        {reserveLive ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              table
                ? t("place.spoken.yourTable", { state: table.confirmed ? "Booked" : "Booking", when: table.when })
                : times.length > 0
                  ? t("place.spoken.reserveFrom", { count: times.length, day: times[0].lead, time: times[0].pill })
                  : t("place.spoken.reserve")
            }
            onPress={onReserve}
            style={({ pressed }) => [styles.button, styles.reserveButton, pressed && pressedSoft]}
          >
            <Icon strokeWidth={2.25} name={table?.confirmed ? "check" : "calendar-check"} size={18} color={colors.onInk} />
            <Text role="button" tone="onInk" numberOfLines={1}>
              {table ? `${table.confirmed ? "Booked" : "Booking"} ${tableSlide?.pill ?? ""}`.trim() : "Reserve"}
            </Text>
          </Pressable>
        ) : null}
        {offersLive ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={row.offers.loading ? t("place.spoken.offersLoading") : offersLabel(place.name, row.offers.slides)}
            onPress={row.offers.works ? onOffers : undefined}
            style={({ pressed }) => [styles.button, styles.buyButton, pressed && pressedSoft]}
          >
            <Icon strokeWidth={2.25} name="tag" size={18} color={colors.onPrepay} />
            <Text role="button" style={{ color: colors.onPrepay }} numberOfLines={1}>Buy Credits</Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Bid Credits: name an amount and let places compete with a bonus"
          onPress={onBid}
          style={({ pressed }) => [styles.button, styles.bidButton, pressed && pressedSoft]}
        >
          <Icon strokeWidth={2.25} name="hand-coins" size={18} color={colors.onBid} />
          <Text role="button" style={{ color: colors.onBid }} numberOfLines={1}>Bid Credits</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rows: { gap: space.sm },
  split: { flexDirection: "row", gap: space.sm },
  // The web's ROW_TILE: the 52pt grey tile, a 6pt frame and 6pt gap.
  tile: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "stretch", backgroundColor: colors.tile, borderRadius: radius.lg, height: tileHeight, padding: 6, gap: 6 },
  lead: { width: 52, alignItems: "center", justifyContent: "center", gap: 4 },
  // The value box, rounded-md inside the frame (ROW_CHIP).
  chip: { flex: 1, minWidth: 0, borderRadius: radius.md, overflow: "hidden", alignItems: "center", justifyContent: "center", paddingHorizontal: space.xs },
  reserveChip: { backgroundColor: colors.reserve },
  // The row's solid buttons (MESITA-6566): 52pt, the glyph beside the word.
  button: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, height: tileHeight, borderRadius: radius.lg, paddingHorizontal: space.xs },
  reserveButton: { backgroundColor: colors.reserve },
  buyButton: { backgroundColor: colors.prepay },
  bidButton: { backgroundColor: colors.bid },
  offersChip: { backgroundColor: colors.prepay },
  // The Credits row: pink edge to edge, the glyph then the words (MESITA-6380).
  creditsRow: { backgroundColor: colors.credits, alignItems: "center", paddingHorizontal: space.md, gap: space.md },
  creditsWords: { flex: 1, minWidth: 0, justifyContent: "center", gap: 2 },
  offChip: { backgroundColor: colors.onPhotoFill },
  track: { alignSelf: "stretch", flex: 1 },
  words: { alignItems: "center", justifyContent: "center", paddingHorizontal: 2 },
  over: { marginBottom: 2 },
  under: { marginTop: 2 },
  dotBox: { height: 18, justifyContent: "center" },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.onInk },
  scrim: { flex: 1, backgroundColor: colors.menuScrim, alignItems: "center", justifyContent: "center", padding: space.xl },
  card: { width: "100%", maxWidth: 384, backgroundColor: colors.paper, borderRadius: radius["2xl"], padding: 20, gap: space.md, boxShadow: shadow.xl },
  close: { height: 44, borderRadius: radius.xl, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center", marginTop: space.md },
});
