import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, TextInput, View } from "react-native";

import { Icon } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { suggestPlaces, type Suggestion } from "@/features/discovery";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import { listPayPlacesPage } from "../api";
import { checkoutOn, placeWhere, prepayBonuses, PREPAY_TILE_NAMES, VOUCHERS, type PayDoor, type PayPlace } from "../places";
import { PlacePhoto } from "./photo";

/** PREPAY OR PAY, ONE LIST (Pato, 2026-11-29, MESITA-5197, the web's
 *  PlaceList): the search, then a white card per place on a grey ground
 *  (MESITA-5249, the web's): the photo, the name and the guest's credits; on
 *  Buy Credits the four rates and one Buy Credits button, on Pay Bill a big
 *  Pay with Buy Credits at its left. The green button opens the place,
 *  where Buy Credits checks out in the app; the blue one opens the QR for
 *  it. Grey boxes in a bordered card before (MESITA-5200..5247). */
export function PlacesSheet({
  door,
  open,
  at,
  onClose,
  onPick,
  onPay,
}: {
  open: boolean;
  /** The guest's place, rounded; null orders by name. */
  at: { lat: number; lng: number } | null;
  onClose: () => void;
  onPick: (id: string) => void;
  /** Pay Bill: the QR for this place. */
  onPay: (id: string) => void;
  /** The tile that opened it: the title and the order (MESITA-5207). */
  door: PayDoor;
}) {
  const t = useT();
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
  // every place on both pages (MESITA-5243), sellers first on Buy Credits and
  // credit first on Pay Bill, in the server's order. The door's lane sets the
  // Batch size; the next page is read at the foot. Nothing is read while the
  // sheet is closed; a new door, place or search starts over.
  const pages = useInfiniteQuery({
    queryKey: ["pay-places-page", door, at?.lat ?? null, at?.lng ?? null, q],
    queryFn: ({ pageParam, signal }) => listPayPlacesPage({ at, door, offset: pageParam, q }, signal),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
    enabled: open,
  });
  const shown: PayPlace[] = pages.data?.pages.flatMap((p) => p.places) ?? [];
  // EVERY PLACE, NOT ONLY MESITA'S (MESITA-6293, the web's PayPick
  // SearchHits, MESITA-4975): a typed search also asks Google, and a place
  // that is not on Mesita is listed under the Mesita ones with a "Not on
  // Mesita" mark and no button. Mesita's own hits are the server's rows
  // above, so only Google-only rows are kept here. One session per typed
  // search, for Google's billing; renewed when the bar is cleared.
  const google = useQuery({
    queryKey: ["pay-google-hits", q, at?.lat ?? null, at?.lng ?? null],
    queryFn: ({ signal }) => suggestPlaces(q, token, at, signal, "fast"),
    enabled: open && q.length > 0,
    staleTime: 60_000,
    retry: false,
  });
  const googleOnly: Suggestion[] = q ? (google.data?.rows ?? []).filter((row) => row.kind !== "location" && !row.mesitaId) : [];
  const googleWaiting = q.length > 0 && google.isFetching;
  const loading = pages.isLoading;
  const failed = pages.isError && shown.length === 0;
  const onRetry = () => void pages.refetch();

  return (
    <Sheet open={open} onClose={onClose} flush>
      <View style={styles.head}>
        <Text role="title" style={styles.title}>{door === "prepay" ? "Buy Credits" : t("pay.payBill")}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.close}>
          <Icon strokeWidth={2.25} name="x" size={24} />
        </Pressable>
      </View>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={t("pay.pick.searchPlace")}
        accessibilityLabel={t("pay.pick.searchPlace")}
        placeholderTextColor={colors.muted}
        style={styles.search}
        autoCorrect={false}
      />
      <View style={styles.banner}>
        <Text role="small" style={{ color: colors.testBannerInk }}>{t(door === "prepay" ? "pay.pick.tipBuy" : "pay.pick.tipPay")}</Text>
      </View>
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
        data={shown}
        onEndReached={pages.hasNextPage && !pages.isFetchingNextPage ? () => void pages.fetchNextPage() : undefined}
        onEndReachedThreshold={0.5}
        keyExtractor={(p) => p.place_id}
        // White cards on a grey ground, both lists (MESITA-5249, the web's).
        style={styles.groundGrey}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => <PlaceCard place={item} door={door} onPick={onPick} onPay={onPay} />}
        // NOTHING TO SHOW (MESITA-6292, the web's PayPick): a search that
        // matched nothing says so; an empty list without a point asks for
        // the location, with one says none is near.
        ListFooterComponent={
          googleOnly.length > 0 ? (
            <View style={styles.list}>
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
    </Sheet>
  );
}

/** A PLACE NOT ON MESITA (MESITA-6293, the web's SearchHit): its name and
 *  address, and the mark; nothing to buy or pay there. */
function GoogleHit({ hit }: { hit: Suggestion }) {
  const t = useT();
  return (
    <View style={styles.card} accessible accessibilityLabel={`${hit.mainText}, ${t("pay.pick.notOn")} Mesita`}>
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

/** A PLACE (MESITA-5249, the web's PlaceCard): one white card. Pay Bill:
 *  who, then Buy Credits (where it sells) at the left of a big Pay. Buy
 *  Credits: who, the rates, one Buy Credits button; a place that sells
 *  nothing is who alone, with "No offers" under its name. */
function PlaceCard({ place, door, onPick, onPay }: { place: PayPlace; door: PayDoor; onPick: (id: string) => void; onPay: (id: string) => void }) {
  const name = place.name ?? "A Mesita place";
  const bonuses = prepayBonuses(place);
  const sellsAny = bonuses.some((b) => b !== null && b !== undefined);
  const t = useT();
  if (door === "pay") {
    // Visible but not payable (MESITA-5327, the web's). NO CHECKOUT HERE
    // (Pato, 2026-12-04, MESITA-5782): Pay Bill off here, so the gray line
    // where Buy Credits says "No offers" and no Pay; the server's
    // `checkout_ok` decides, `outside_ok` only from an older server. A
    // search hit is a row of the same list, so it carries the flag too.
    const payable = checkoutOn(place);
    const noCheckout = payable ? null : t("pay.noCheckout");
    if (!payable && !sellsAny) {
      return (
        <View style={styles.card}>
          <Who place={place} name={name} note={noCheckout} />
        </View>
      );
    }
    return (
      <View style={styles.card}>
        <Who place={place} name={name} note={noCheckout} />
        <View style={styles.acts}>
          {sellsAny ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t("pay.pick.buyAt", { place: name })} onPress={() => onPick(place.place_id)} style={[styles.btn, styles.buySide, payable ? null : styles.buyAlone]}>
              {/* The percent, as Pay has its QR (Pato, 2026-12-04, MESITA-5539,
                  the web's BuyCredits): the Pay page's Buy Credits mark, Pay's size. */}
              <Icon strokeWidth={2.25} name="percent" size={20} color={colors.onPrepay} />
              <Text role="strong" style={{ color: colors.onPrepay }}>Buy Credits</Text>
            </Pressable>
          ) : null}
          {payable ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t("pay.pick.payAt", { place: name })} onPress={() => onPay(place.place_id)} style={[styles.btn, styles.pay]}>
              <Icon strokeWidth={2.25} name="qr" size={20} color={colors.onPayBill} />
              <Text role="strong" style={{ color: colors.onPayBill }}>Pay</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  }
  return (
    <View style={styles.card}>
      <Who place={place} name={name} note={sellsAny ? null : t("pay.pick.noOffers")} />
      {/* THE TIERS, SUPER VISIBLE (MESITA-5251, the web's): each one it
          sells is a solid green box with the percent big and bold; one it
          does not sell is a grey box with a dash (MESITA-5255). The button is black. */}
      {sellsAny ? (
        <View style={styles.grid}>
          {/* One stop for the screen reader: the place and every tier's bonus
              (a label on a View is read only when the View is accessible). */}
          <View
            style={styles.rates}
            accessible
            accessibilityRole="text"
            accessibilityLabel={`${t("pay.pick.bonusAt", { place: name })}: ${VOUCHERS.map((_, i) => `${PREPAY_TILE_NAMES[i]} ${bonuses[i] === null || bonuses[i] === undefined ? "no bonus" : `+${bonuses[i]}%`}`).join(", ")}`}
          >
            {VOUCHERS.map((key, i) => {
              const pct = bonuses[i];
              const off = pct === null || pct === undefined;
              return (
                <View key={key} style={[styles.rate, off ? styles.rateOff : styles.rateOn]}>
                  <Text role="tileLabel" tone={off ? "muted" : undefined} style={off ? undefined : styles.rateInk}>{PREPAY_TILE_NAMES[i]}</Text>
                  <Text role={off ? "tileLabel" : "tileValue"} tone={off ? "muted" : undefined} style={off ? undefined : styles.rateInk}>{off ? "–" : `+${pct}%`}</Text>
                </View>
              );
            })}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t("pay.pick.buyAt", { place: name })} onPress={() => onPick(place.place_id)} style={[styles.btn, styles.buy]}>
            <Text role="strong" style={{ color: colors.onInk }}>Buy Credits</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { height: 56, flexDirection: "row", alignItems: "center", paddingLeft: space.lg },
  title: { flex: 1 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  search: { letterSpacing: 0, minHeight: 48, borderRadius: radius.xl, backgroundColor: colors.fill, paddingHorizontal: space.md, color: colors.ink, marginHorizontal: space.lg, marginBottom: space.md },
  banner: { backgroundColor: colors.testBanner, paddingHorizontal: space.lg, paddingVertical: space.md },
  // 12px off the sides, between cards and inside a card (MESITA-5249).
  list: { padding: space.md, gap: space.md },
  groundGrey: { backgroundColor: colors.fill },
  // No border: the grey ground is the contrast (MESITA-5249).
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], padding: space.md, gap: space.md },
  who: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.md },
  name: { flex: 1 },
  credits: { alignItems: "flex-end" },
  // ONE GRID (MESITA-5263, the web's): tiers and button are one 44px row,
  // 12px corners, 8px apart.
  grid: { gap: space.sm },
  rates: { flexDirection: "row", gap: space.sm },
  rate: { flex: 1, height: 44, borderRadius: radius.xl, gap: 2, alignItems: "center", justifyContent: "center" },
  rateOn: { backgroundColor: colors.prepay },
  // Not sold here: a grey box (MESITA-5255, the web's).
  rateOff: { backgroundColor: colors.fill },
  rateInk: { color: colors.onPrepay },
  acts: { flexDirection: "row", gap: space.sm },
  // A card's button: one 44px grid row (MESITA-5263), a full touch target.
  btn: { height: 44, borderRadius: radius.xl, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm },
  // Black on Buy Credits, so green means a tier (MESITA-5251).
  buy: { backgroundColor: colors.ink },
  // The smaller one, at Pay's left (MESITA-5249). AS WIDE AS ITS MARK AND
  // WORDS (MESITA-5539): with the percent it needs 134 pt and a third of the
  // row is 106 pt on a 375 pt phone, so it takes what it needs and Pay the
  // rest (the web's `min-w-max`); about the third MESITA-5293 asked for
  // ("make buy credits 33% and pay bill 66%") on a 430 pt phone.
  // The Pay page's Buy Credits tile, the same green (MESITA-5251).
  buySide: { paddingHorizontal: space.sm, backgroundColor: colors.prepay },
  // No Pay beside it ("No checkout here", MESITA-5327/5782): the full row.
  buyAlone: { flex: 1 },
  // Pay, the big one: the Pay Bill tile's sky, no ring (MESITA-5251, the web's).
  pay: { flex: 1, backgroundColor: colors.payBill },
  note: { padding: space.lg },
  empty: { padding: space.sm },
  notOn: { borderRadius: radius.xl, backgroundColor: colors.fill, paddingHorizontal: space.sm, paddingVertical: space.xs },
  notOnText: { textAlign: "center" },
});
