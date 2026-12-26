import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import { bidPlaces, wholePct, type Bid, type BidAnswer, type BidSize, type BidsRead } from "../bids";
import { placeFar } from "../places";
import { PlacePhoto } from "./photo";

/** THE BLUE CARD OF A BID (MESITA-7662): its size, what the guest pays, what
 *  they get at once and the bonus that follows, and the fixed bonus in the
 *  black box. Send a bid, the bid as it waits and How it works draw the same
 *  one. Every number is the server's; a bonus it did not say draws no bonus. */
export function BidOfferCard({
  size,
  amountCents,
  bonusCents,
  bonusBps,
  currency,
  hours,
  children,
}: {
  size: BidSize | null;
  amountCents: number;
  bonusCents: number | null;
  bonusBps: number | null;
  currency: string;
  /** Whole hours between Accept and the bonus. */
  hours: number;
  children?: ReactNode;
}) {
  const t = useT();
  const money = (cents: number) => moneyLabel(cents, currency);
  return (
    <View style={styles.blue}>
      <View style={styles.offer}>
        <View style={styles.grow}>
          <Text role="voucherSize" tone="onBid" style={styles.kicker}>{size ? t(`bids.size.${size}`) : t("bids.offer.yours")}</Text>
          <Text role="payLine" tone="onBid">{t("bids.offer.pay", { amount: money(amountCents) })}</Text>
          <Text role="payLine" tone="onBid">{t("bids.offer.getNow", { amount: money(amountCents) })}</Text>
          {bonusCents !== null && bonusCents > 0 ? <Text role="payLine" tone="onBid">{t("bids.offer.getBonus", { amount: money(bonusCents), count: hours })}</Text> : null}
        </View>
        {bonusBps !== null && bonusBps > 0 ? (
          <View style={styles.pct}>
            <Text role="payTitle" tone="onBid" numberOfLines={1} adjustsFontSizeToFit>{t("bids.offer.pct", { pct: wholePct(bonusBps) })}</Text>
            <Text role="voucherBonus" tone="onBid">{t("bids.offer.bonus")}</Text>
          </View>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** Bids are not offered here: the one line both bid screens answer with. */
export function BidsOff() {
  const t = useT();
  return (
    <View style={styles.off}>
      <Text role="body" tone="muted">{t("bids.notAvailable")}</Text>
    </View>
  );
}

const ANSWER_KEY: Record<BidAnswer, string> = {
  waiting: "bids.answer.waiting",
  not_now: "bids.answer.notNow",
  card_declined: "bids.answer.cardDeclined",
  accepted: "bids.answer.accepted",
  no_answer: "bids.answer.noAnswer",
};

/** A place's name as the bid screens say it. */
export function bidPlaceLabel(read: BidsRead, id: string | null | undefined, fallback: string): string {
  return (id ? read.names[id]?.name : null) ?? read.places.find((p) => p.place_id === id)?.name ?? fallback;
}

/** THE PLACES OF A BID (MESITA-7662), one row each: the photo, the name over
 *  how far it is, and what the place said. */
export function BidPlaceRows({ bid, read }: { bid: Bid; read: BidsRead }) {
  const t = useT();
  return (
    <View style={styles.places}>
      {bidPlaces(bid).map(({ place_id: id, answer }, i) => {
        const place = read.places.find((p) => p.place_id === id);
        const far = place ? placeFar(place) : null;
        return (
          <View key={id} style={[styles.place, i > 0 && styles.rule]}>
            <PlacePhoto place={{ photo: place?.photo ?? read.names[id]?.photo ?? null }} size={40} />
            <View style={styles.grow}>
              <Text role="payLine" numberOfLines={1}>{read.names[id]?.name ?? place?.name ?? t("bids.ticket.aPlace")}</Text>
              {far ? <Text role="small" tone="muted">{far}</Text> : null}
            </View>
            <Text role="label" tone={answer === "accepted" ? "ink" : "muted"}>{t(ANSWER_KEY[answer])}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  off: { flex: 1, backgroundColor: colors.page, alignItems: "center", justifyContent: "center" },
  blue: { gap: space.lg, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.bid },
  offer: { flexDirection: "row", alignItems: "center", gap: space.md },
  kicker: { marginBottom: space.xs },
  pct: { width: 96, height: 96, borderRadius: radius.base, paddingHorizontal: space.xs, alignItems: "center", justifyContent: "center", gap: space.xs, backgroundColor: colors.payBill },
  places: { borderRadius: radius.md, backgroundColor: colors.paper },
  place: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  rule: { borderTopWidth: 1, borderTopColor: colors.fill },
});
