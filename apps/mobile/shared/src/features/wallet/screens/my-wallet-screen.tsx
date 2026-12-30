import { useQuery } from "@tanstack/react-query";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { DarkHeader } from "@/components/dark-header";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedSoft, radius, space } from "@/theme";

import { SETTLING_READ_MS, walletQuery } from "../api";
import { LastUpdated, notRefreshed } from "../components/last-updated";
import { CARD_ROW, WalletCard } from "../components/wallet-card";
import { cardNote, myPlacesQuery, type MyPlace } from "../my-places";

// THE WALLET, ONE PAGE FOR BOTH GUEST APPS (MESITA-8063, MESITA-8174; Pato,
// 2026-12-30: "el wallet va a ser exactamente el mismo"). Buy Credits and Pay
// Bill stand on top, just those two; then every card, one row each, the last
// used first; then Add card (MESITA-8203; Pato, 2026-12-30: "(just two) then
// all the cards"). A tap on a card pushes that place's own page (MESITA-8095). A
// read that failed never reads as an empty wallet: that would look like lost
// money.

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
  const rows = places.data;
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
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={places.isRefetching} onRefresh={() => void places.refetch()} tintColor={colors.muted} />}
        >
          <View style={styles.actions}>
            <View style={styles.flex}>
              <Button paired kind="buy" icon="percent" label={t("app.label.buyCredits")} onPress={onBuy} />
            </View>
            <View style={styles.flex}>
              <Button paired kind="dark" icon="qr" label={t("pay.payBill")} onPress={onPay} />
            </View>
          </View>
          {rows && notRefreshed(places) ? <LastUpdated at={places.dataUpdatedAt} /> : null}
          <View style={styles.cards}>
            {!rows ? (
              <>
                <Skeleton style={styles.bone} />
                <Skeleton style={styles.bone} />
              </>
            ) : (
              rows.map((place) => (
                <Card
                  key={place.place_id}
                  place={place}
                  bill={place.place_id === billPlaceId}
                  confirming={confirming.data?.places.includes(place.place_id) === true}
                  onPress={() => go(`/wallet/place/${encodeURIComponent(place.place_id)}`)}
                />
              ))
            )}
            {rows && addCard ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t("pay.cards.add")} onPress={addCard} style={({ pressed }) => [styles.add, pressed && pressedSoft]}>
                <Icon name="plus" size={20} strokeWidth={2.25} />
                <Text role="heading">{t("pay.cards.add")}</Text>
              </Pressable>
            ) : null}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

function Card({ place, bill, confirming, onPress }: { place: MyPlace; bill: boolean; confirming: boolean; onPress: () => void }) {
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
  return (
    <WalletCard
      place={{ name, photo: place.photo_url, color: place.card_color }}
      amount={amount}
      notes={notes}
      label={[t("pay.card.label", { place: name, amount }), ...said].join(", ")}
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { flex: 1, backgroundColor: colors.paper },
  content: { flexGrow: 1, padding: space.lg, gap: space.lg },
  actions: { flexDirection: "row", gap: space.sm },
  cards: { gap: space.md },
  bone: { width: "100%", height: CARD_ROW, borderRadius: radius.panel },
  add: { minHeight: CARD_ROW, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, borderRadius: radius.panel, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.inkRing },
});
