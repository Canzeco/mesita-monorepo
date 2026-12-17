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
import { checkoutOn, placeFar, placeWhere, prepayBonuses, PREPAY_TILE_NAMES, VOUCHERS, type PayDoor, type PayPlace } from "../places";
import { PlacePhoto } from "./photo";

/** PAY BILL OR BUY CREDITS, ONE LIST EACH (MESITA-5197; the canvas Pato
 *  approved, MESITA-6779): the search, then a white card per place on a grey
 *  ground with the photo, the name, where it is and the guest's credits.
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
  // every place on Buy Credits, sellers first; on Pay Bill the places that
  // can take a bill, credit first; in the server's order. The door's lane sets the
  // Batch size; the next page is read at the foot. A new
  // place or search starts over.
  const pages = useInfiniteQuery({
    queryKey: ["pay-places-page", door, at?.lat ?? null, at?.lng ?? null, q],
    queryFn: ({ pageParam, signal }) => listPayPlacesPage({ at, door, offset: pageParam, q }, signal),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
  });
  // Pay Bill lists only places that can take a bill (Pato, MESITA-7240: no
  // Commerce account, no Pay Bill); the server already leaves the rest out.
  const listed: PayPlace[] = pages.data?.pages.flatMap((p) => p.places) ?? [];
  const shown = door === "pay" ? listed.filter(checkoutOn) : listed;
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
      <TaskHeader title={door === "pay" ? t("pay.payBill") : "Buy Credits"} line={at ? t("pay.pick.nearYou") : null} back={onBack} />
      {/* THE GREEN TIP IS BACK (Pato, MESITA-7157; gone with MESITA-7096):
          buying credits first earns a bonus, and the strip opens that list.
          Edge to edge, under the header and over the search (Pato, MESITA-7233). */}
      {door === "pay" ? (
        <Pressable accessibilityRole="button" onPress={onBuy} testID="buy-tip" style={({ pressed }) => [styles.tip, pressed && styles.tipPressed]}>
          <Icon strokeWidth={2.25} name="percent" size={20} color={colors.onPrepay} />
          <Text role="small" tone="onPrepay" style={styles.name}>
            <Text role="paySmall" tone="onPrepay">{t("pay.pick.tipWord")}</Text> {t("pay.pick.tip")}
          </Text>
          <Icon strokeWidth={2.25} name="chevron-right" size={18} color={colors.onPrepay} />
        </Pressable>
      ) : null}
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={t("pay.pick.searchPlace")}
        accessibilityLabel={t("pay.pick.searchPlace")}
        placeholderTextColor={colors.muted}
        style={[styles.search, door === "prepay" ? styles.searchPrepay : styles.searchPay]}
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
        // Buy Credits: white cards on a grey ground (MESITA-5249). Pay Bill:
        // all white, each card with its thin edge (Pato, MESITA-7096).
        style={door === "prepay" ? styles.groundGrey : null}
        contentContainerStyle={[door === "prepay" ? styles.list : styles.listPay, { paddingBottom: insets.bottom + space.lg }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderItem={({ item }) => <PlaceCard place={item} door={door} onPick={onPick} onPay={onPay} />}
        // NOTHING TO SHOW (MESITA-6292, the deleted web guest app's PayPick): a search that
        // matched nothing says so; an empty list without a point asks for
        // the location, with one says none is near.
        ListFooterComponent={
          googleOnly.length > 0 ? (
            <View style={styles.list}>
              {googleOnly.map((hit) => (
                <GoogleHit key={hit.placeId} hit={hit} edged={door === "pay"} />
              ))}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          loading || failed || pages.isFetching || googleWaiting || googleOnly.length > 0 ? undefined : (
            <Text role="body" tone="muted" style={styles.empty}>
              {q ? t("pay.pick.noMatch", { query: q }) : door === "pay" ? t("pay.pick.nonePay") : at ? t("pay.pick.noneNearby") : t("pay.pick.turnOnLocation")}
            </Text>
          )
        }
      />
    </View>
  );
}

/** A PLACE NOT ON MESITA (MESITA-6293, the deleted web guest app's SearchHit): its name and
 *  address, and the mark; nothing to buy or pay there. */
function GoogleHit({ hit, edged }: { hit: Suggestion; edged: boolean }) {
  const t = useT();
  return (
    <View style={[styles.card, edged && styles.cardPay]} accessible accessibilityLabel={`${hit.mainText}, ${t("pay.pick.notOn")} Mesita`}>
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
    </View>
  );
}

/** WHO (the web's): the photo, the name on two lines, the credits at the
 *  right. $0 is plain muted type, never a box (MESITA-5249). */
function Who({ place, name, note }: { place: PayPlace; name: string; note?: string | null }) {
  const cents = place.available_cents ?? 0;
  const where = placeWhere(place);
  return (
    <View style={styles.who}>
      <PlacePhoto place={place} size={48} />
      <View style={styles.name}>
        <Text role="strong" numberOfLines={2}>{name}</Text>
        {/* Where it is, on both lists (MESITA-5256, the web's). */}
        {where ? <Text role="small" tone="muted" numberOfLines={1}>{where}</Text> : null}
        {note ? <Text role="small" tone="muted">{note}</Text> : null}
      </View>
      <View style={styles.credits}>
        <Text role={cents > 0 ? "numeric" : "body"} tone={cents > 0 ? "ink" : "muted"}>{moneyLabel(cents, place.currency ?? "mxn")}</Text>
        <Text role="small" tone="muted">credits</Text>
      </View>
    </View>
  );
}

/** A PLACE (MESITA-5249, MESITA-6779): one white card. Pay Bill (MESITA-7096):
 *  the name, how far and the credits here, then one wide Pay Bill. Buy Credits:
 *  who, then Small and Big; a place that sells nothing is who alone, with
 *  "No offers". */
function PlaceCard({ place, door, onPick, onPay }: { place: PayPlace; door: PayDoor; onPick: (id: string, voucher: string) => void; onPay: (id: string) => void }) {
  const t = useT();
  const name = place.name ?? "A Mesita place";
  if (door === "pay") {
    const line = [placeFar(place), t("pay.pick.credits", { amount: moneyLabel(place.available_cents ?? 0, place.currency ?? "mxn") })].filter(Boolean).join(" · ");
    return (
      <View style={[styles.card, styles.cardPay]}>
        <View style={styles.who}>
          <PlacePhoto place={place} size={48} />
          <View style={styles.name}>
            <Text role="strong" numberOfLines={2}>{name}</Text>
            <Text role="small" tone="muted" numberOfLines={1}>{line}</Text>
          </View>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t("pay.pick.payAt", { place: name })} onPress={() => onPay(place.place_id)} style={({ pressed }) => [styles.pay, pressed && pressedStyle]}>
          <Text role="strong" tone="onPayBill">{t("pay.payBill")}</Text>
        </Pressable>
      </View>
    );
  }
  const bonuses = prepayBonuses(place);
  const sellsAny = bonuses.some((b) => b !== null);
  return (
    <View style={[styles.card, styles.cardPrepay]}>
      <Who place={place} name={name} note={sellsAny ? null : t("pay.pick.noOffers")} />
      {sellsAny ? (
        <View style={styles.vouchers}>
          {VOUCHERS.map((key, i) => {
            const pct = bonuses[i] ?? null;
            if (pct === null) {
              return (
                <View key={key} accessible accessibilityLabel={`${PREPAY_TILE_NAMES[i]}. ${t("pay.pick.notSold")}`} style={[styles.voucher, styles.voucherOff]}>
                  <Text role="tileValue" tone="offInk">{PREPAY_TILE_NAMES[i]}</Text>
                  <Text role="tileLabel" tone="offInk" numberOfLines={1}>{t("pay.pick.notSold")}</Text>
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
                accessibilityLabel={`${t("pay.pick.buyAt", { place: name })}: ${PREPAY_TILE_NAMES[i]} +${pct}%${price ? `, ${price}` : ""}`}
                onPress={() => onPick(place.place_id, key)}
                style={({ pressed }) => [styles.voucher, styles.voucherOn, pressed && pressedStyle]}
              >
                <Text role="tileValue" tone="onPrepay">{`${PREPAY_TILE_NAMES[i]} +${pct}%`}</Text>
                {price ? <Text role="tileLabel" tone="onPrepay" numberOfLines={1}>{price}</Text> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  search: { letterSpacing: 0, minHeight: 48, borderRadius: radius.xl, backgroundColor: colors.fill, paddingHorizontal: space.md, color: colors.ink, marginHorizontal: space.lg, marginTop: space.lg, marginBottom: space.md },
  searchPrepay: { borderRadius: radius.sm },
  searchPay: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, marginBottom: 0 },
  tip: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm, backgroundColor: colors.prepay },
  // It fades when pressed: a shrink would pull it off the edges.
  tipPressed: { opacity: 0.85 },
  // 12px off the sides, between cards and inside a card (MESITA-5249).
  list: { padding: space.md, gap: space.md },
  listPay: { padding: space.lg, gap: space.md },
  groundGrey: { backgroundColor: colors.fill },
  // No border: the grey ground is the contrast (MESITA-5249).
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], padding: space.md, gap: space.md },
  cardPay: { borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, padding: space.lg },
  who: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.md },
  name: { flex: 1 },
  credits: { alignItems: "flex-end" },
  cardPrepay: { borderRadius: radius.md },
  vouchers: { flexDirection: "row", gap: space.sm },
  voucher: { flex: 1, minHeight: 56, borderRadius: radius.sm, gap: 2, paddingHorizontal: space.xs, alignItems: "center", justifyContent: "center" },
  voucherOn: { backgroundColor: colors.prepay },
  voucherOff: { backgroundColor: colors.fill },
  pay: { minHeight: 44, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.payBill },
  note: { padding: space.lg },
  empty: { padding: space.sm },
  notOn: { borderRadius: radius.xl, backgroundColor: colors.fill, paddingHorizontal: space.sm, paddingVertical: space.xs },
  notOnText: { textAlign: "center" },
});
