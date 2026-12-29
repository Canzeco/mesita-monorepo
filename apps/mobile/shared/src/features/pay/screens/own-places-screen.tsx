import { useQuery } from "@tanstack/react-query";
import { FlatList, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { MiniHeader } from "@/components/mini-header";
import { PageLoading } from "@/components/page-loading";
import { TaskHeader } from "@/components/task-header";
import { useCapabilities } from "@/features/auth";
import { LastUpdated, myPlacesQuery, notRefreshed, type MyPlace } from "@/features/wallet";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { colors, space } from "@/theme";

import { useOpenBillPlace } from "../use-open-bill";
import { BuyTip } from "./buy-tip";
import { LiveBid } from "./live-bid";
import { PlaceBox, placeListStyles, Who } from "./place-box";
import { PlaceButton, placeButtonRow } from "./place-button";

type OwnDoor = "pay" | "prepay" | "gift";

/** PAY BILL, BUY CREDITS AND GIFT CREDITS OVER THE GUEST'S OWN PLACES (Mesita Mini,
 *  MESITA-8063; Mesita, MESITA-8122): the
 *  three lists' own boxes and buttons, over the guest's own places alone. No
 *  search and no place they did not add.
 *
 *  PAY BILL AND BUY CREDITS ARE THE PAY AND BUY TABS (MESITA-8094; Pato,
 *  2026-12-27: "en Pay también tienes que seleccionar en qué lugar pagar … que
 *  se parezca a la móvil app"). With no `onBack` the list is a tab's own page:
 *  Mini's dark header, no Back, and the bar under it.
 *  Pay Bill reads as Mesita's own list does: the green tip into Buy Credits,
 *  what can take a bill first and the rest grey; each Pay Bill button wears
 *  the QR it opens (Pato: "igual y un botón de QR"). A bill that already waits for
 *  the guest and a live bid are one tap away, over the list, also while it is
 *  empty or could not be read: they are money already moving. */
export function OwnPlacesScreen({ door, onBack, onPick, onAdd, onBuy, onMethod, onBid }: {
  door: OwnDoor;
  /** Left out: the list is a tab's own page. */
  onBack?: () => void;
  onPick: (placeId: string) => void;
  onAdd: () => void;
  /** Pay Bill's green tip opens Buy Credits. */
  onBuy?: () => void;
  /** A tab's header has the Method chip; it opens Payment methods. */
  onMethod?: () => void;
  /** Mesita: opens the live bid, whose row shows while one waits. */
  onBid?: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const read = useQuery(myPlacesQuery);
  const { payments } = useCapabilities();
  const billPlace = useOpenBillPlace(door === "pay" && payments);
  const name = t(door === "pay" ? "pay.payBill" : door === "prepay" ? "app.label.buyCredits" : "pay.label.giftCredits");
  const isOn = (place: MyPlace) => (door === "pay" ? place.pay_bill : door === "prepay" ? place.buy : place.gift);
  const rows = read.data;
  return (
    <View style={styles.page}>
      {onBack ? <TaskHeader title={name} back={onBack} /> : <MiniHeader onMethod={payments ? onMethod : undefined} />}
      {door === "pay" && onBuy ? <BuyTip line={t("pay.pick.tip")} onPress={onBuy} /> : null}
      {payments ? (
        <View style={styles.now}>
          <View />
          {/* The bill that waits for the guest, at its place. */}
          {billPlace ? <Button kind="dark" icon="qr" label={t("pay.tile.seeBill")} onPress={() => onPick(billPlace)} /> : null}
          {onBid ? <LiveBid onPress={onBid} /> : null}
        </View>
      ) : null}
      {!rows ? (
        // Offline a read waits and never fails: that is said too, not spun on (MESITA-8079).
        notRefreshed(read) ? (
          <ErrorState
            title={t("pay.mini.loadFailed")}
            message={t("pay.mini.creditsSafe")}
            offline={read.fetchStatus === "paused" || (read.error instanceof EdgeError && read.error.kind === "network")}
            onRetry={() => void read.refetch()}
          />
        ) : (
          <PageLoading />
        )
      ) : rows.length === 0 ? (
        <EmptyState icon="qr" title={t("pay.mini.emptyTitle")} message={t("pay.mini.noPlaces")} action={{ label: t("pay.mini.scan"), onPress: onAdd }} />
      ) : (
        <FlatList
          // What works comes first, each half last used first.
          data={[...rows.filter(isOn), ...rows.filter((place) => !isOn(place))]}
          keyExtractor={(place) => place.place_id}
          // Under a tab's page the bar already keeps clear of the home indicator.
          contentContainerStyle={[placeListStyles.list, { paddingBottom: (onBack ? insets.bottom : 0) + space.lg }]}
          ListHeaderComponent={
            // The list last read, and that it is: the amounts may be old.
            notRefreshed(read) ? <LastUpdated at={read.dataUpdatedAt} /> : undefined
          }
          renderItem={({ item }) => {
            const place = item.name ?? t("pay.label.aMesitaPlace");
            return (
              <PlaceBox>
                <Who place={{ place_id: item.place_id, name: place, photo: item.photo_url, distance_m: null, currency: item.currency, available_cents: item.spendable_cents }} name={place} note={door === "gift" && !item.gift && item.pending_cents > 0 ? t("pay.gift.pending") : null} />
                <View style={placeButtonRow}>
                  <PlaceButton look={door === "prepay" ? "buy" : door} icon={door === "pay" ? "qr" : undefined} name={name} label={door === "pay" ? t("pay.pick.payAt", { place }) : `${name}, ${place}`} onPress={isOn(item) ? () => onPick(item.place_id) : undefined} />
                </View>
              </PlaceBox>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  // The empty first child makes the gap also stand above each row, and with
  // no row the box takes no room.
  now: { gap: space.lg, paddingHorizontal: space.lg },
});
