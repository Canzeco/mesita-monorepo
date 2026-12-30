import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { DarkHeader } from "@/components/dark-header";
import { Skeleton } from "@/components/skeleton";
import { moneyLabel } from "@/generated/shared/lib/money";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import { SETTLING_READ_MS, walletQuery } from "../api";
import { Tile } from "../components/card-actions";
import { LastUpdated, notRefreshed } from "../components/last-updated";
import { CARD_PEEK, cardHeight, WalletCard } from "../components/wallet-card";
import { cardNote, myPlacesQuery, rowSlot, type MyPlace } from "../my-places";

// MESITA WALLET'S FIRST PAGE (MESITA-8063; Pato, 2026-12-26: "Wallet just show
// the cards", "like apple wallet"): the guest's own cards in one stack, the
// last used in front and whole, the others showing their head behind it. A tap
// on a card pushes that place's own page (MESITA-8095; Pato, 2026-12-28: "al
// seleccionar un restaurante en wallet, quiero que se mueva de derecha a
// izquierda"); nothing opens in place. A read that failed never reads as an
// empty wallet: that would look like lost money.

// BOTH GUEST APPS OPEN THIS PAGE (Pato, 2026-12-30, MESITA-8174: "el wallet va a
// ser exactamente el mismo"): it is Mesita's Wallet tab too.

// BUY CREDITS AND PAY BILL ON TOP, THEN THE CARDS, THEN ADD CARD (MESITA-8203;
// Pato, 2026-12-30: "(just two) then all the cards"). The header's dark band
// runs down behind the two tiles, as on a place's card page, whose colours they
// wear ("more harmony between header and buttons").

export function MyWalletScreen({ billPlaceId, onMethod, onBuy, onPay, buyListsAll = false, onAdd, onOtherSignIn, go }: {
  /** The header's Method chip opens Payment methods. */
  onMethod: () => void;
  /** The place of an open bill (features/pay reads it), or null. */
  billPlaceId: string | null;
  /** Buy Credits' list of places. */
  onBuy: () => void;
  /** The Pay tab, where a place is picked for Pay Bill. */
  onPay: () => void;
  /** Buy Credits lists every place (Mesita), not the guest's own alone, so
   *  buying at a new one adds its card. */
  buyListsAll?: boolean;
  /** The camera, for a place's QR; left out where there is none (a browser). */
  onAdd?: () => void;
  onOtherSignIn: () => void;
  go: (path: string) => void;
}) {
  const t = useT();
  const places = useQuery(myPlacesQuery);
  const confirming = useQuery({
    ...walletQuery((read) => ({ settling: read.settling === true, places: read.purchases.filter((p) => p.ticket_status !== "failed").map((p) => p.place_id) })),
    refetchInterval: (query) => (query.state.data?.settling === true ? SETTLING_READ_MS : false),
  });
  const [width, setWidth] = useState(0);
  const rows = places.data;
  const height = cardHeight(width);
  // The camera adds a card at once; without one, buying at a new place does.
  const addCard = onAdd ?? (buyListsAll ? onBuy : undefined);
  return (
    <View style={styles.page}>
      <DarkHeader home onMethod={onMethod} />
      {!rows && notRefreshed(places) ? (
        <ErrorState
          title={t("pay.wallet.loadFailed")}
          message={t("pay.wallet.creditsSafe")}
          offline={places.fetchStatus === "paused" || (places.error instanceof EdgeError && places.error.kind === "network")}
          onRetry={() => void places.refetch()}
        />
      ) : rows?.length === 0 ? (
        <View style={styles.flex}>
          {buyListsAll ? (
            <EmptyState icon="wallet" title={t("pay.cards.none")} message={t("pay.cards.noneLine")} action={{ label: t("app.label.buyCredits"), onPress: onBuy }} />
          ) : (
            <EmptyState icon="qr" title={t("pay.wallet.emptyTitle")} message={t("pay.wallet.emptyLine")} action={onAdd && { label: t("pay.wallet.scan"), onPress: onAdd }} />
          )}
          {buyListsAll && onAdd ? <Button kind="quiet" icon="qr" label={t("pay.wallet.scan")} onPress={onAdd} /> : null}
          <Button kind="quiet" label={t("pay.wallet.otherSignIn")} onPress={onOtherSignIn} />
        </View>
      ) : (
        <>
          <View style={styles.band}>
            <Tile look="buy" icon="percent" name={t("app.label.buyCredits")} line={t("pay.cards.getBonus")} onPress={onBuy} />
            <Tile look="pay" icon="qr" name={t("pay.payBill")} line={t("pay.wallet.card.atPlace")} onPress={onPay} />
          </View>
          <ScrollView
            contentContainerStyle={styles.content}
            refreshControl={<RefreshControl refreshing={places.isRefetching} onRefresh={() => void places.refetch()} tintColor={colors.muted} />}
          >
            {rows && notRefreshed(places) ? <LastUpdated at={places.dataUpdatedAt} /> : null}
            <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
              {!rows || width === 0 ? (
                <Skeleton style={styles.bone} />
              ) : (
                // The last used card is drawn last, in front.
                <View style={{ height: height + (rows.length - 1) * CARD_PEEK }}>
                  {[...rows].reverse().map((place, i) => (
                    <View key={place.place_id} style={[styles.layer, { top: i * CARD_PEEK }]}>
                      <Card
                        place={place}
                        height={height}
                        whole={i === rows.length - 1}
                        bill={place.place_id === billPlaceId}
                        confirming={confirming.data?.places.includes(place.place_id) === true}
                        onPress={() => go(`/wallet/place/${encodeURIComponent(place.place_id)}`)}
                      />
                    </View>
                  ))}
                </View>
              )}
            </View>
            {rows && addCard ? <Button kind="grey" label={t("pay.cards.add")} icon="plus" onPress={addCard} /> : null}
            <View style={styles.flex} />
          </ScrollView>
        </>
      )}
    </View>
  );
}

function Card({ place, height, whole, bill, confirming, onPress }: { place: MyPlace; height: number; whole: boolean; bill: boolean; confirming: boolean; onPress: () => void }) {
  const t = useT();
  const name = place.name ?? t("pay.label.aMesitaPlace");
  const amount = moneyLabel(place.credits_cents, place.currency);
  const note = cardNote(place, { bill, confirming });
  const words = (key: string) => t(key, note?.cents == null ? {} : { amount: moneyLabel(note.cents, place.currency) });
  // A bonus still to land is always said, beside whatever else waits here.
  const pending = place.pending_cents > 0 ? t("pay.card.pendingPlus", { amount: moneyLabel(place.pending_cents, place.currency) }) : null;
  const notes = [
    ...(note && note.key !== "pay.card.pendingPlus" ? [{ icon: note.icon, text: words(note.short ?? note.key) }] : []),
    ...(pending ? [{ icon: "clock" as const, text: pending, bonus: true }] : []),
  ];
  const said = notes.map((n) => n.text);
  const slot = rowSlot(place.credits_cents, note);
  return (
    <WalletCard
      place={{ name, photo: place.photo_url, color: place.card_color }}
      height={height}
      amount={amount}
      peek={slot && { icon: slot.note?.icon ?? null, text: slot.cents == null ? words(slot.note?.short ?? slot.note?.key ?? "") : amount }}
      notes={notes}
      whole={whole}
      label={[t("pay.card.label", { place: name, amount }), ...said].join(", ")}
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { flex: 1, backgroundColor: colors.paper },
  band: { flexDirection: "row", gap: space.md, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.lg, backgroundColor: colors.ink, borderBottomLeftRadius: radius.panel, borderBottomRightRadius: radius.panel },
  content: { flexGrow: 1, padding: space.lg, gap: space.lg },
  layer: { position: "absolute", left: 0, right: 0 },
  bone: { width: "100%", aspectRatio: 1.586, borderRadius: radius.panel },
});
