import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { colors, radius, space } from "@/theme";

import { PAY_BATCH_DEFAULT } from "../api";
import { orderPlaces, placeBonuses, placeWhere, PREPAY_TILE_NAMES, PREPAY_TILES, type PayDoor, type PayPlace } from "../places";
import { PlacePhoto } from "./photo";

/** PREPAY OR PAY, ONE LIST (Pato, 2026-11-29, MESITA-5197, the web's
 *  PlaceList): the search, then a white card per place on a grey ground
 *  (MESITA-5249, the web's): the photo, the name and the guest's credits; on
 *  Buy Credits the four rates and one Buy Credits button, on Pay Bill a big
 *  Pay with Buy Credits at its left. Buying stays on the web, so a green
 *  button opens the place; the blue one opens the QR for it. Grey boxes in
 *  a bordered card before (MESITA-5200..5247). */
export function PlacesSheet({
  door,
  open,
  places,
  batch = PAY_BATCH_DEFAULT,
  loading,
  failed,
  onClose,
  onPick,
  onPay,
  onRetry,
}: {
  open: boolean;
  places: PayPlace[];
  /** How many cards show at once, then as many more at the foot (the
   *  Paypage lane's Batch size, MESITA-5263, the web's). */
  batch?: number;
  loading: boolean;
  failed: boolean;
  onClose: () => void;
  onPick: (id: string) => void;
  /** Pay Bill: the QR for this place. */
  onPay: (id: string) => void;
  onRetry?: () => void;
  /** The tile that opened it: the title and the order (MESITA-5207). */
  door: PayDoor;
}) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Every place on both pages (MESITA-5243, the web's); sellers lead on Buy Credits.
    const list = places.filter((p) => !q || (p.name ?? "").toLowerCase().includes(q));
    // Credits first, then nearest; by name when no row has a distance.
    return orderPlaces(list, list.some((p) => p.distance_m !== null), door);
  }, [places, query, door]);
  // BATCHES (MESITA-5263, the web's): the first batch, then the next at the
  // foot. A new door or search starts over at one batch.
  const view = `${door}|${query}`;
  const [more, setMore] = useState<{ view: string; n: number }>({ view, n: 0 });
  const extra = more.view === view ? more.n : 0;
  const shown = rows.slice(0, batch * (1 + extra));
  const hasMore = shown.length < rows.length;

  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.sheet, { paddingTop: insets.top }]}>
        <View style={styles.head}>
          <Text role="title" style={styles.title}>{door === "prepay" ? "Buy Credits" : "Pay Bill"}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.close}>
            <Icon strokeWidth={2.25} name="x" size={24} />
          </Pressable>
        </View>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search a place"
          placeholderTextColor={colors.muted}
          style={styles.search}
          autoCorrect={false}
        />
        <View style={styles.banner}>
          <Text role="small" style={{ color: colors.testBannerInk }}>Tip: Buy credits before paying bill to get bonus.</Text>
        </View>
        {failed ? (
          <View style={styles.note}>
            <Text role="label">{"Couldn't load the places"}</Text>
            <Text role="small" tone="muted">Check your connection and try again.</Text>
            {onRetry ? (
              <Pressable accessibilityRole="button" onPress={onRetry}>
                <Text role="label">Try again</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {loading ? <Text role="body" tone="muted" style={styles.note}>Loading places.</Text> : null}
        <FlatList
          data={shown}
          onEndReached={hasMore ? () => setMore({ view, n: extra + 1 }) : undefined}
          onEndReachedThreshold={0.5}
          keyExtractor={(p) => p.place_id}
          // White cards on a grey ground, both lists (MESITA-5249, the web's).
          style={styles.groundGrey}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => <PlaceCard place={item} door={door} onPick={onPick} onPay={onPay} />}
        />
      </View>
    </Modal>
  );
}

/** "$34,756": whole pesos, no cents, no currency word (the web's wholeMoney). */
function wholeMoney(cents: number, currency: string): string {
  return moneyLabel(cents, currency).replace(/MX$/, "").replace(/\.00$/, "");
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
        <Text role={cents > 0 ? "numeric" : "body"} tone={cents > 0 ? "ink" : "muted"}>{wholeMoney(cents, place.currency ?? "mxn")}</Text>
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
  const bonuses = placeBonuses(place);
  const sellsAny = bonuses.some((b) => b !== null && b !== undefined);
  if (door === "pay") {
    return (
      <View style={styles.card} accessibilityLabel={name}>
        <Who place={place} name={name} />
        <View style={styles.acts}>
          {sellsAny ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Buy credits at ${name}`} onPress={() => onPick(place.place_id)} style={[styles.btn, styles.buySide]}>
              <Text role="strong" style={{ color: colors.onPrepay }}>Buy Credits</Text>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" accessibilityLabel={`Pay bill at ${name}`} onPress={() => onPay(place.place_id)} style={[styles.btn, sellsAny ? styles.payShare : styles.pay]}>
            <Icon strokeWidth={2.25} name="qr" size={20} color={colors.onPayBill} />
            <Text role="strong" style={{ color: colors.onPayBill }}>Pay</Text>
          </Pressable>
        </View>
      </View>
    );
  }
  return (
    <View style={styles.card} accessibilityLabel={name}>
      <Who place={place} name={name} note={sellsAny ? null : "No offers"} />
      {/* THE TIERS, SUPER VISIBLE (MESITA-5251, the web's): each one it
          sells is a solid green box with the percent big and bold; one it
          does not sell is a grey box with a dash (MESITA-5255). The button is black. */}
      {sellsAny ? (
        <View style={styles.grid}>
          <View style={styles.rates} accessibilityLabel={`Bonus at ${name}`}>
            {PREPAY_TILES.map((key, i) => {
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
          <Pressable accessibilityRole="button" accessibilityLabel={`Buy credits at ${name}`} onPress={() => onPick(place.place_id)} style={[styles.btn, styles.buy]}>
            <Text role="strong" style={{ color: colors.onInk }}>Buy Credits</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.paper },
  head: { height: 56, flexDirection: "row", alignItems: "center", paddingLeft: space.lg },
  title: { flex: 1 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  search: { minHeight: 48, borderRadius: radius.xl, backgroundColor: colors.fill, paddingHorizontal: space.md, color: colors.ink, marginHorizontal: space.lg, marginBottom: space.md },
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
  // The smaller one, at Pay's left (MESITA-5249): one third of the row to
  // Pay's two (MESITA-5293: "make buy credits 33% and pay bill 66%").
  // The Pay page's Buy Credits tile, the same green (MESITA-5251).
  buySide: { flex: 1, backgroundColor: colors.prepay },
  // Pay, the big one: the Pay Bill tile's sky, no ring (MESITA-5251, the web's).
  pay: { flex: 1, backgroundColor: colors.payBill },
  payShare: { flex: 2, backgroundColor: colors.payBill },
  note: { padding: space.lg },
});
