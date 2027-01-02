import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useEffect, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FlatList, Pressable, StyleSheet, TextInput, View } from "react-native";

import { Button } from "@/components/button";
import { DarkHeader } from "@/components/dark-header";
import { Text } from "@/components/text";
import { suggestPlaces, useActiveLocation, type Suggestion } from "@/features/discovery";
import { moneyLabel } from "@/generated/shared/lib/money";
import { CARDS_PATH, features } from "@/lib/app-features";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import { payPlacesPageQuery } from "../api";
import { checkoutOn, prepayBonuses, prepayTileName, VOUCHERS, type PayDoor, type PayPlace } from "../places";
import { takesBidNow } from "../bids";
import { useBids } from "../use-bids";
import { useOpenBillPlace } from "../use-open-bill";
import { BuyTip } from "./buy-tip";
import { LiveBid } from "./live-bid";
import { PlacePhoto } from "./photo";
import { PlaceBox, placeListStyles, Who } from "./place-box";
import { PlaceButton, placeButtonRow } from "./place-button";

/** PAY BILL OR BUY CREDITS, ONE LIST EACH (MESITA-5197; the canvas Pato
 *  approved, MESITA-6779): the search, then one card per place (PlaceBox)
 *  with the photo, the name, where it is and the guest's credits.
 *  The guest's own places come first, the nearest on top, then every other
 *  (Pato, 2026-12-28, MESITA-8099: "tus lugares primero"), the server's order.
 *  Both wear the dark header with Method, as Mesita Wallet's Buy and
 *  Pay tabs do; no title, the buttons say what each list is for.
 *  PAY BILL IS MESITA'S PAY TAB (MESITA-8174): with no `onBack` the list is the
 *  tab's own page, and what already moves stands over it, the open bill and the
 *  live bid. Buy Credits is a page over the tabs, with Back.
 *  Pay Bill: one Pay Bill button with the QR it opens, under a green tip strip
 *  that turns the list into Buy Credits. Buy Credits: the two vouchers as two green
 *  buttons, each with its bonus and price; one opens the place's offers with
 *  that voucher picked. A place that sells no voucher and takes bids has one
 *  blue Bid button instead, which opens the same page (MESITA-7775): there it
 *  holds the Bid card alone. */
export function PlacesScreen({
  door,
  onBack,
  onPick,
  onPay,
  onBuy,
  onMethod,
  onBid,
}: {
  /** Left out: the list is a tab's own page. */
  onBack?: () => void;
  /** A voucher's button: the place's offers with it picked. */
  onPick: (id: string, voucher: string) => void;
  /** Pay Bill: the QR for this place. */
  onPay: (id: string) => void;
  /** The green tip on Pay Bill: the Buy Credits list. */
  onBuy: () => void;
  /** The header's Method button: Payment methods. */
  onMethod: () => void;
  /** The live bid's row (MESITA-6543), on the tab's own page: the bid as it waits. */
  onBid?: () => void;
  /** Pay Bill or Buy Credits: the order and the buttons (MESITA-5207). */
  door: PayDoor;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  // The bill that waits for the guest, read again while the tab is in front (MESITA-5993).
  const billPlace = useOpenBillPlace(!onBack);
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
  // every place, in the server's order (the guest's own first; on Pay Bill the
  // others that can take a bill next). The door's lane sets the Batch
  // size; the next page is read at the foot. A new
  // place or search starts over.
  const pages = useInfiniteQuery(payPlacesPageQuery({ door, at, q }));
  // Both doors list every place (Pato, MESITA-7257); a card says what is off.
  const shown: PayPlace[] = pages.data?.pages.flatMap((p) => p.places) ?? [];
  // EVERY PLACE, NOT ONLY MESITA'S (MESITA-6293,
  // MESITA-4975): a typed search also asks Google, and a place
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
  // THE PLACES THAT TAKE A BID NOW (MESITA-7775): the bids read Pay already
  // warmed, asked only on Buy Credits. Flag off, not read yet or failed:
  // none, and every card keeps its two voucher buttons. A place with no bid
  // of either size left takes none (takesBidNow): no Bid button there.
  const bids = useBids(features.bids && door === "prepay").query.data;
  const takesBids = (id: string) => features.bids && takesBidNow(id, bids?.places ?? []);
  const loading = pages.isLoading;
  const failed = pages.isError && shown.length === 0;
  const onRetry = () => void pages.refetch();

  return (
    <View style={styles.page}>
      <DarkHeader cards={CARDS_PATH} onBack={onBack} onMethod={onMethod} />
      <BuyTip line={t("pay.pick.tip")} onPress={door === "pay" ? onBuy : undefined} />
      <View style={styles.now}>
        <View />
        {billPlace ? <Button kind="dark" icon="qr" label={t("pay.tile.seeBill")} onPress={() => onPay(billPlace)} /> : null}
        {onBid ? <LiveBid onPress={onBid} /> : null}
      </View>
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
        contentContainerStyle={[placeListStyles.list, { paddingBottom: (onBack ? insets.bottom : 0) + space.lg }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderItem={({ item }) => <PlaceCard place={item} door={door} bid={door === "prepay" && takesBids(item.place_id)} onPick={onPick} onPay={onPay} />}
        // NOTHING TO SHOW (MESITA-6292): a search that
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

/** A PLACE NOT ON MESITA (MESITA-6293): its name and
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
 *  wide Pay Bill, or Small, Medium and Big. Where it does nothing the same buttons
 *  stay, grey and blocked, saying Not available (Pato, MESITA-7394). `bid`:
 *  the place takes a bid now; with no voucher on sale its blocked buttons
 *  give way to one Bid button into its Buy Credits page (MESITA-7775). */
function PlaceCard({ place, door, bid, onPick, onPay }: { place: PayPlace; door: PayDoor; bid: boolean; onPick: (id: string, voucher: string) => void; onPay: (id: string) => void }) {
  const t = useT();
  const name = place.name ?? "A Mesita place";
  if (door === "pay") {
    const on = checkoutOn(place);
    return (
      <PlaceBox>
        <Who place={place} name={name} />
        <View style={placeButtonRow}>
          <PlaceButton look="pay" icon="qr" name={t("pay.payBill")} label={t("pay.pick.payAt", { place: name })} onPress={on ? () => onPay(place.place_id) : undefined} />
        </View>
      </PlaceBox>
    );
  }
  const bonuses = prepayBonuses(place);
  if (bid && bonuses.every((pct) => pct === null)) {
    return (
      <PlaceBox>
        <Who place={place} name={name} />
        <View style={placeButtonRow}>
          <PlaceButton look="bid" name={t("pay.label.bid")} line={t("bids.tileLine")} label={`${t("pay.pick.buyAt", { place: name })}: ${t("pay.label.bid")}, ${t("bids.tileLine")}`} onPress={() => onPick(place.place_id, "")} />
        </View>
      </PlaceBox>
    );
  }
  return (
    <PlaceBox>
      <Who place={place} name={name} />
      <View style={placeButtonRow}>
        {VOUCHERS.map((key, i) => {
          const pct = bonuses[i] ?? null;
          if (pct === null) return <PlaceButton key={key} tight look="buy" name={prepayTileName(i)} label={prepayTileName(i)} />;
          // The server's price; an older server sends none and the button
          // shows the bonus alone.
          const cents = place.offers?.voucher_cents?.[key];
          const price = cents ? t("pay.offer.payAmount", { amount: moneyLabel(cents, place.currency ?? "mxn") }) : null;
          return (
            <PlaceButton
              key={key}
              tight
              look="buy"
              name={`${prepayTileName(i)} +${pct}%`}
              line={price}
              label={`${t("pay.pick.buyAt", { place: name })}: ${prepayTileName(i)} +${pct}%${price ? `, ${price}` : ""}`}
              onPress={() => onPick(place.place_id, key)}
            />
          );
        })}
      </View>
    </PlaceBox>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  // The empty first child makes the gap also stand above each row, and with
  // no row the box takes no room.
  now: { gap: space.lg, paddingHorizontal: space.lg },
  google: { gap: space.md, marginTop: space.md },
  who: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.md },
  name: { flex: 1 },
  note: { padding: space.lg },
  empty: { padding: space.sm },
  notOn: { borderRadius: radius.xl, backgroundColor: colors.fill, paddingHorizontal: space.sm, paddingVertical: space.xs },
  notOnText: { textAlign: "center" },
});
