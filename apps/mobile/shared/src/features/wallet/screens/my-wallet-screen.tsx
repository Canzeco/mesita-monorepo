import { useQuery } from "@tanstack/react-query";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { SETTLING_READ_MS, walletQuery } from "../api";
import { MyPlaceActions } from "../components/card-actions";
import { CardFace, CardPanel } from "../components/card-face";
import { LastUpdated, notRefreshed } from "../components/last-updated";
import { PoweredBy } from "../components/powered-by";
import { cardNote, myPlacesQuery, rowSlot, type MyPlace } from "../my-places";

// MESITA MINI'S FIRST PAGE (MESITA-8063): the guest's own cards, last used
// first. The first stands whole with what can be done there; the others follow
// under it, a row each. A read that failed never
// reads as an empty wallet: that would look like lost money.

export function MyWalletScreen({ billPlaceId, onAdd, onOtherSignIn, go }: {
  /** The place of an open bill (features/pay reads it), or null. */
  billPlaceId: string | null;
  onAdd: () => void;
  onOtherSignIn: () => void;
  go: (path: string) => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const places = useQuery(myPlacesQuery);
  const confirming = useQuery({
    ...walletQuery((read) => ({ settling: read.settling === true, places: read.purchases.filter((p) => p.ticket_status !== "failed").map((p) => p.place_id) })),
    refetchInterval: (query) => (query.state.data?.settling === true ? SETTLING_READ_MS : false),
  });
  const cardOf = (place: MyPlace, row = false) => (
    <Card
      key={place.place_id}
      place={place}
      row={row}
      bill={place.place_id === billPlaceId}
      confirming={confirming.data?.places.includes(place.place_id) === true}
      onPress={() => go(`/wallet/place/${encodeURIComponent(place.place_id)}`)}
    />
  );
  const rows = places.data;
  return (
    <View style={styles.page}>
      <View style={[styles.band, { paddingTop: insets.top }]}>
        <View accessible accessibilityRole="header" accessibilityLabel={t("pay.mini.title")} style={styles.words}>
          <Text role="wordmark" tone="ink">Mesita</Text>
          <Text role="wordmark" tone="muted">{t("pay.mini.wallet")}</Text>
        </View>
      </View>
      {!rows && notRefreshed(places) ? (
        <ErrorState
          title={t("pay.mini.loadFailed")}
          message={t("pay.mini.creditsSafe")}
          offline={places.fetchStatus === "paused" || (places.error instanceof EdgeError && places.error.kind === "network")}
          onRetry={() => void places.refetch()}
        />
      ) : rows?.length === 0 ? (
        <View style={styles.flex}>
          <EmptyState icon="qr" title={t("pay.mini.emptyTitle")} message={t("pay.mini.emptyLine")} action={{ label: t("pay.mini.scan"), onPress: onAdd }} />
          <Button kind="quiet" label={t("pay.mini.otherSignIn")} onPress={onOtherSignIn} />
          <PoweredBy />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={places.isRefetching} onRefresh={() => void places.refetch()} tintColor={colors.muted} />}
        >
          {rows && notRefreshed(places) ? <LastUpdated at={places.dataUpdatedAt} /> : null}
          {!rows ? (
            <Skeleton style={styles.bone} />
          ) : (
            <>
              <CardPanel>
                {cardOf(rows[0])}
                <MyPlaceActions place={rows[0]} go={go} />
              </CardPanel>
              {rows.length > 1 ? <View style={styles.rows}>{rows.slice(1).map((place) => cardOf(place, true))}</View> : null}
            </>
          )}
          <Button label={t("pay.addPlace")} icon="plus" onPress={onAdd} />
          <Text role="small" tone="muted" style={styles.centered}>{t("pay.mini.onlyYours")}</Text>
          <View style={styles.flex} />
          <PoweredBy />
        </ScrollView>
      )}
    </View>
  );
}

function Card({ place, row, bill, confirming, onPress }: { place: MyPlace; row: boolean; bill: boolean; confirming: boolean; onPress: () => void }) {
  const t = useT();
  const name = place.name ?? t("pay.label.aMesitaPlace");
  const amount = moneyLabel(place.credits_cents, place.currency);
  const note = cardNote(place, { bill, confirming });
  const words = (key: string) => t(key, note?.cents == null ? {} : { amount: moneyLabel(note.cents, place.currency) });
  const said = note ? words(note.key) : null;
  const label = `${t("pay.card.label", { place: name, amount })}${said ? `, ${said}` : ""}`;
  const slot = row ? rowSlot(place.credits_cents, note) : { cents: place.credits_cents };
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => pressed && pressedStyle}>
      <CardFace
        card={{ name, photo: place.photo_url }}
        placeId={place.place_id}
        row={row}
        amount={slot?.cents == null ? null : amount}
        pill={note ? { icon: note.icon, text: words(row ? note.short ?? note.key : note.key) } : null}
        label={label}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centered: { textAlign: "center" },
  page: { flex: 1, backgroundColor: colors.paper },
  band: { backgroundColor: colors.paper, borderBottomWidth: 1, borderColor: colors.hairline },
  words: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg },
  content: { flexGrow: 1, padding: space.lg, gap: space.lg },
  // A line of white between them, so two of one color never join.
  rows: { gap: space.xs },
  bone: { width: "100%", aspectRatio: 1.586, borderRadius: radius.panel },
});
