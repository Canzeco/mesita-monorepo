import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useEffect, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FlatList, Pressable, StyleSheet, TextInput, View } from "react-native";

import { Icon } from "@/components/icon";
import { TaskHeader } from "@/components/task-header";
import { Text } from "@/components/text";
import { suggestPlaces, useActiveLocation, type Suggestion } from "@/features/discovery";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { listPayPlacesPage } from "../api";
import { checkoutOn, prepayBonuses, prepayTileName, VOUCHERS, type PayDoor, type PayPlace } from "../places";
import { BuyTip } from "./buy-tip";
import { PlacePhoto } from "./photo";
import { PlaceBox, placeListStyles, Who } from "./place-box";

/** PAY BILL OR BUY CREDITS, ONE LIST EACH (MESITA-5197; the canvas Pato
 *  approved, MESITA-6779): the search, then one card per place (PlaceBox)
 *  with the photo, the name, where it is and the guest's credits.
 *  Pay Bill: one black Pay Bill button, under a green tip strip that turns
 *  the list into Buy Credits. Buy Credits: the two vouchers as two green
 *  buttons, each with its bonus and price; one opens the place's offers with
 *  that voucher picked. */
export function PlacesScreen({
  door,
  onBack,
  onPick,
  onPay,
  onBuy,
}: {
  onBack: () => void;
  /** A voucher's button: the place's offers with it picked. */
  onPick: (id: string, voucher: string) => void;
  /** Pay Bill: the QR for this place. */
  onPay: (id: string) => void;
  /** The green tip on Pay Bill: the Buy Credits list. */
  onBuy: () => void;
  /** The tile that opened it: the title and the order (MESITA-5207). */
  door: PayDoor;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { location } = useActiveLocation();
  // The guest's place, rounded; null orders by name.
  const at = location ? { lat: location.lat, lng: location.lng } : null;
  const [query, setQuery] = useState("");
  // The search asks the server a moment after typing stops.
  const [q, setQ] = useState("");
  const [token, setToken] = useState(() => Crypto.randomUUID());
  useEffect(() => {
    const id = setTimeout(() => {
      const next = query.trim().length >= 2 ? query.trim() : "";
      setQ(next);
      // A cleared bar ends Google's search session (MESITA-6293).
      if (!next) setToken(Crypto.randomUUID());
    }, 300);
    return () => clearTimeout(id);
  }, [query]);
  // ONE BATCH AT A TIME FROM THE SERVER (MESITA-5323, the web's MESITA-5312;
  // Pato: "you are actually loading all the instances and that is wrong"):
  // every place, in the server's order (Pay Bill: the ones that can take a
  // bill first). The door's lane sets the Batch
  // size; the next page is read at the foot. A new
  // place or search starts over.
  const pages = useInfiniteQuery({
    queryKey: ["pay-places-page", door, at?.lat ?? null, at?.lng ?? null, q],
    queryFn: ({ pageParam, signal }) => listPayPlacesPage({ at, door, offset: pageParam, q }, signal),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
  });
  // Both doors list every place (Pato, MESITA-7257); a card says what is off.
  const shown: PayPlace[] = pages.data?.pages.flatMap((p) => p.places) ?? [];
  // EVERY PLACE, NOT ONLY MESITA'S (MESITA-6293, the deleted web guest app's PayPick
  // SearchHits, MESITA-4975): a typed search also asks Google, and a place
  // that is not on Mesita is listed under the Mesita ones with a "Not on
  // Mesita" mark and no button. Mesita's own hits are the server's rows
  // above, so only Google-only rows are kept here. One session per typed
  // search, for Google's billing; renewed when the bar is cleared.
  const google = useQuery({
    queryKey: ["pay-google-hits", q, at?.lat ?? null, at?.lng ?? null],
    queryFn: ({ signal }) => suggestPlaces(q, token, at, signal, "fast"),
    enabled: q.length > 0,
    staleTime: 60_000,
    retry: false,
  });
  const googleOnly: Suggestion[] = q ? (google.data?.rows ?? []).filter((row) => row.kind !== "location" && !row.mesitaId) : [];
  const googleWaiting = q.length > 0 && google.isFetching;
  const loading = pages.isLoading;
  const failed = pages.isError && shown.length === 0;
  const onRetry = () => void pages.refetch();

  return (
    <View style={styles.page}>
      <TaskHeader title={door === "pay" ? t("pay.payBill") : t("app.label.buyCredits")} line={at ? t("pay.pick.nearYou") : null} back={onBack} />
      <BuyTip line={t("pay.pick.tip")} onPress={door === "pay" ? onBuy : undefined} />
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={t("pay.pick.searchPlace")}
        accessibilityLabel={t("pay.pick.searchPlace")}
        placeholderTextColor={colors.muted}
        style={placeListStyles.search}
        autoCorrect={false}
      />
      {failed ? (
        <View style={styles.note}>
          <Text role="label">{t("pay.pick.loadFailed")}</Text>
          <Text role="small" tone="muted">{t("pay.checkConnection")}</Text>
          <Pressable accessibilityRole="button" onPress={onRetry}>
            <Text role="label">{t("pay.checkoutRetry")}</Text>
          </Pressable>
        </View>
      ) : null}
      {loading ? <Text role="body" tone="muted" style={styles.note}>{t("pay.pick.loading")}</Text> : null}
      <FlatList
        automaticallyAdjustKeyboardInsets
        data={shown}
        onEndReached={pages.hasNextPage && !pages.isFetchingNextPage ? () => void pages.fetchNextPage() : undefined}
        onEndReachedThreshold={0.5}
        keyExtractor={(p) => p.place_id}
        contentContainerStyle={[placeListStyles.list, { paddingBottom: insets.bottom + space.lg }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderItem={({ item }) => <PlaceCard place={item} door={door} onPick={onPick} onPay={onPay} />}
        // NOTHING TO SHOW (MESITA-6292, the deleted web guest app's PayPick): a search that
        // matched nothing says so; an empty list without a point asks for
        // the location, with one says none is near.
        ListFooterComponent={
          googleOnly.length > 0 ? (
            <View style={styles.google}>
              {googleOnly.map((hit) => (
                <GoogleHit key={hit.placeId} hit={hit} />
              ))}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          loading || failed || pages.isFetching || googleWaiting || googleOnly.length > 0 ? undefined : (
            <Text role="body" tone="muted" style={styles.empty}>
              {q ? t("pay.pick.noMatch", { query: q }) : at ? t("pay.pick.noneNearby") : t("pay.pick.turnOnLocation")}
            </Text>
          )
        }
      />
    </View>
  );
}

/** A PLACE NOT ON MESITA (MESITA-6293, the deleted web guest app's SearchHit): its name and
 *  address, and the mark; nothing to buy or pay there. */
function GoogleHit({ hit }: { hit: Suggestion }) {
  const t = useT();
  return (
    <PlaceBox label={t("pay.label.mesita", { mainText: hit.mainText, notOn: t("pay.pick.notOn") })}>
      <View style={styles.who}>
        <PlacePhoto place={{ photo: null }} size={48} />
        <View style={styles.name}>
          <Text role="strong" numberOfLines={2}>{hit.mainText}</Text>
          {hit.secondaryText ? <Text role="small" tone="muted" numberOfLines={1}>{hit.secondaryText}</Text> : null}
        </View>
        <View style={styles.notOn}>
          <Text role="small" tone="muted" style={styles.notOnText}>{`${t("pay.pick.notOn")}\nMesita`}</Text>
        </View>
      </View>
    </PlaceBox>
  );
}

/** A PLACE (MESITA-5249, MESITA-6779): who, then what this door does there: one
 *  wide Pay Bill, or Small and Big. Where it does nothing the same buttons
 *  stay, grey and blocked, saying Not available (Pato, MESITA-7394). */
function PlaceCard({ place, door, onPick, onPay }: { place: PayPlace; door: PayDoor; onPick: (id: string, voucher: string) => void; onPay: (id: string) => void }) {
  const t = useT();
  const name = place.name ?? "A Mesita place";
  if (door === "pay") {
    const on = checkoutOn(place);
    return (
      <PlaceBox>
        <Who place={place} name={name} />
        {on ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("pay.pick.payAt", { place: name })} onPress={() => onPay(place.place_id)} style={({ pressed }) => [styles.pay, pressed && pressedStyle]}>
            <Text role="strong" tone="onPayBill">{t("pay.payBill")}</Text>
          </Pressable>
        ) : (
          <View
            accessible
            accessibilityRole="button"
            accessibilityState={{ disabled: true }}
            accessibilityLabel={`${t("pay.payBill")}. ${t("pay.pick.notAvailable")}`}
            style={[styles.pay, styles.payOff]}
          >
            <Icon name="lock" size={16} strokeWidth={2} color={colors.offInk} />
            <Text role="strong" tone="offInk">{`${t("pay.payBill")} · ${t("pay.pick.notAvailable")}`}</Text>
          </View>
        )}
      </PlaceBox>
    );
  }
  const bonuses = prepayBonuses(place);
  return (
    <PlaceBox>
      <Who place={place} name={name} />
      <View style={styles.vouchers}>
        {VOUCHERS.map((key, i) => {
          const pct = bonuses[i] ?? null;
          if (pct === null) {
            return (
              <View key={key} accessible accessibilityRole="button" accessibilityState={{ disabled: true }} accessibilityLabel={`${prepayTileName(i)}. ${t("pay.pick.notAvailable")}`} style={[styles.voucher, styles.voucherOff]}>
                <Text role="tileValue" tone="offInk">{prepayTileName(i)}</Text>
                <Text role="tileLabel" tone="offInk" numberOfLines={1}>{t("pay.pick.notAvailable")}</Text>
              </View>
            );
          }
          // The server's price; an older server sends none and the button
          // shows the bonus alone.
          const cents = place.offers?.voucher_cents?.[key];
          const price = cents ? t("pay.offer.payAmount", { amount: moneyLabel(cents, place.currency ?? "mxn") }) : null;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityLabel={`${t("pay.pick.buyAt", { place: name })}: ${prepayTileName(i)} +${pct}%${price ? `, ${price}` : ""}`}
              onPress={() => onPick(place.place_id, key)}
              style={({ pressed }) => [styles.voucher, styles.voucherOn, pressed && pressedStyle]}
            >
              <Text role="tileValue" tone="onPrepay">{`${prepayTileName(i)} +${pct}%`}</Text>
              {price ? <Text role="tileLabel" tone="onPrepay" numberOfLines={1}>{price}</Text> : null}
            </Pressable>
          );
        })}
      </View>
    </PlaceBox>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  google: { gap: space.md, marginTop: space.md },
  who: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.md },
  name: { flex: 1 },
  vouchers: { flexDirection: "row", gap: space.sm },
  voucher: { flex: 1, minHeight: 56, borderRadius: radius.sm, gap: 2, paddingHorizontal: space.xs, alignItems: "center", justifyContent: "center" },
  voucherOn: { backgroundColor: colors.prepay },
  voucherOff: { backgroundColor: colors.fill },
  payOff: { flexDirection: "row", gap: space.sm, backgroundColor: colors.fill },
  pay: { minHeight: 44, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.payBill },
  note: { padding: space.lg },
  empty: { padding: space.sm },
  notOn: { borderRadius: radius.xl, backgroundColor: colors.fill, paddingHorizontal: space.sm, paddingVertical: space.xs },
  notOnText: { textAlign: "center" },
});
