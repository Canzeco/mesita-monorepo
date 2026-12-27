import { useQuery } from "@tanstack/react-query";
import { FlatList, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { PageLoading } from "@/components/page-loading";
import { TaskHeader } from "@/components/task-header";
import { LastUpdated, myPlacesQuery, notRefreshed, type MyPlace } from "@/features/wallet";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { colors, space } from "@/theme";

import { PlaceBox, placeListStyles, Who } from "./place-box";
import { PlaceButton, placeButtonRow } from "./place-button";

type OwnDoor = "pay" | "prepay" | "gift";

/** PAY BILL, BUY CREDITS AND GIFT CREDITS IN MESITA MINI (MESITA-8063): the
 *  three lists' own boxes and buttons, over the guest's own places alone. No
 *  search and no place they did not add. */
export function OwnPlacesScreen({ door, onBack, onPick, onAdd }: { door: OwnDoor; onBack: () => void; onPick: (placeId: string) => void; onAdd: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const read = useQuery(myPlacesQuery);
  const name = t(door === "pay" ? "pay.payBill" : door === "prepay" ? "app.label.buyCredits" : "pay.label.giftCredits");
  const isOn = (place: MyPlace) => (door === "pay" ? place.pay_bill : door === "prepay" ? place.buy : place.gift);
  const rows = read.data;
  return (
    <View style={styles.page}>
      <TaskHeader title={name} back={onBack} />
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
          contentContainerStyle={[placeListStyles.list, { paddingBottom: insets.bottom + space.lg }]}
          // The list last read, and that it is: the amounts may be old.
          ListHeaderComponent={notRefreshed(read) ? <LastUpdated at={read.dataUpdatedAt} /> : undefined}
          renderItem={({ item }) => {
            const place = item.name ?? t("pay.label.aMesitaPlace");
            return (
              <PlaceBox>
                <Who place={{ place_id: item.place_id, name: place, photo: item.photo_url, distance_m: null, currency: item.currency, available_cents: item.spendable_cents }} name={place} note={door === "gift" && !item.gift && item.pending_cents > 0 ? t("pay.gift.pending") : null} />
                <View style={placeButtonRow}>
                  <PlaceButton look={door === "prepay" ? "buy" : door} name={name} label={`${name}, ${place}`} onPress={isOn(item) ? () => onPick(item.place_id) : undefined} />
                </View>
              </PlaceBox>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: colors.paper } });
