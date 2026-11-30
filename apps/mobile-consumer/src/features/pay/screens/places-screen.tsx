import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { colors, radius, space } from "@/theme";

import { orderPlaces, placeBonuses, PREPAY_TILE_NAMES, PREPAY_TILES, type PayDoor, type PayPlace } from "../places";
import { PlacePhoto } from "./photo";

/** MESITA-5246: Pay Bill is one card of rows; Buy Credits a card per place
 *  with the rates as a table and one Buy Credits button (below).
 *  PREPAY OR PAY, ONE LIST (Pato, 2026-11-29, MESITA-5197, the web's
 *  PlaceList, design BC1): the search, then a box per place: photo, name,
 *  the guest's credits there and Pay in blue on top, each a box (MESITA-5200,
 *  Pato's sketch 2), then Welcome in sky tint (MESITA-5198) and Small ·
 *  Medium · Big in green across the full width. Buying stays on the web, so a green box opens
 *  the place; the blue one opens the QR for it. No tiles over the list and
 *  no Filters (MESITA-5194's before). */
export function PlacesSheet({
  door,
  open,
  places,
  loading,
  failed,
  onClose,
  onPick,
  onPay,
  onRetry,
}: {
  open: boolean;
  places: PayPlace[];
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
          data={rows}
          keyExtractor={(p) => p.place_id}
          // Buy Credits: white cards on a grey ground (MESITA-5247, the web's).
          style={door === "prepay" ? styles.groundGrey : undefined}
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

/** A PLACE (MESITA-5246, the web's PlaceCard): on Pay Bill a row of the one
 *  card; on Buy Credits a card with the name and credits in grey boxes, the
 *  rates as a table you read, and one Buy Credits button. */
function PlaceCard({ place, door, onPick, onPay }: { place: PayPlace; door: PayDoor; onPick: (id: string) => void; onPay: (id: string) => void }) {
  const name = place.name ?? "A Mesita place";
  const credits = wholeMoney(place.available_cents ?? 0, place.currency ?? "mxn");
  const bonuses = placeBonuses(place);
  const sellsAny = bonuses.some((b) => b !== null && b !== undefined);
  const nameBox = (
    <View style={[styles.info, styles.nameBox]}>
      <PlacePhoto place={place} size={40} />
      <Text role="strong" numberOfLines={2} style={styles.name}>{name}</Text>
    </View>
  );
  // Credits on every card, $0 too (MESITA-5221), at the left (MESITA-5243).
  const creditsBox = (
    <View style={[styles.info, styles.credits]}>
      <Text role="numeric">{credits}</Text>
      <Text role="caption" tone="muted">credits</Text>
    </View>
  );
  if (door === "pay") {
    // PAY BILL, BACK TO THE BOXES (MESITA-5247, the web's): the place over
    // Buy Credits and the credits, Pay one tall box down the right.
    return (
      <View style={styles.card} accessibilityLabel={name}>
        <View style={styles.top}>
          <View style={styles.left}>
            <View style={styles.top}>{nameBox}</View>
            <View style={styles.top}>
              {sellsAny ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`Buy credits at ${name}`} onPress={() => onPick(place.place_id)} style={[styles.box, styles.boxBuy]}>
                  <Text role="strong" style={{ color: colors.onBuyDeep }}>Buy Credits</Text>
                </Pressable>
              ) : null}
              {creditsBox}
            </View>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Pay bill at ${name}`} onPress={() => onPay(place.place_id)} style={styles.payTall}>
            <Icon strokeWidth={2.25} name="qr" size={32} color={colors.onPayBill} />
            <Text role="strong" style={{ color: colors.onPayBill }}>Pay</Text>
          </Pressable>
        </View>
      </View>
    );
  }
  return (
    <View style={styles.card} accessibilityLabel={name}>
      <View style={styles.top}>
        {nameBox}
        {creditsBox}
      </View>
      {/* BUY CREDITS, DESIGN D (MESITA-5246): the rates as a plain table
          (a dash for one it does not sell), then one Buy Credits button. */}
      {sellsAny ? (
        <>
          <View style={styles.rates} accessibilityLabel={`Bonus at ${name}`}>
            {PREPAY_TILES.map((key, i) => {
              const pct = bonuses[i];
              const off = pct === null || pct === undefined;
              return (
                <View key={key} style={[styles.rate, i > 0 ? styles.rateSplit : null]}>
                  <Text role="caption" tone="muted">{PREPAY_TILE_NAMES[i]}</Text>
                  <Text role="numeric" tone={off ? "muted" : undefined} style={off ? undefined : styles.rateOn}>{off ? "–" : `+${pct}%`}</Text>
                </View>
              );
            })}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Buy credits at ${name}`} onPress={() => onPick(place.place_id)} style={styles.buy}>
            <Text role="strong" style={{ color: colors.onBuyDeep }}>Buy Credits</Text>
          </Pressable>
        </>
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
  list: { padding: space.sm, gap: space.sm },
  // Stronger than a hairline (MESITA-5246: "make the borders separating each place stronger").
  groundGrey: { backgroundColor: colors.fill },
  left: { flex: 1, gap: 6 },
  box: { flex: 1, height: 56, borderRadius: radius.xl, alignItems: "center", justifyContent: "center" },
  boxBuy: { backgroundColor: colors.buyDeep },
  // Pay one tall box down the right (MESITA-5228), the only solid sky box.
  payTall: { width: 112, alignSelf: "stretch", alignItems: "center", justifyContent: "center", gap: 4, backgroundColor: colors.payBill, borderRadius: radius["3xl"], borderWidth: 1.5, borderColor: colors.payRing },
  card: { backgroundColor: colors.paper, borderWidth: 2, borderColor: colors.placeBorder, borderRadius: radius["2xl"], padding: space.sm, gap: space.sm },
  rates: { flexDirection: "row", borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border },
  rate: { flex: 1, alignItems: "center", paddingVertical: space.sm, gap: 2 },
  rateSplit: { borderLeftWidth: 1, borderColor: colors.border },
  rateOn: { color: colors.good },
  buy: { height: 48, borderRadius: radius["2xl"], backgroundColor: colors.buyDeep, alignItems: "center", justifyContent: "center" },
  top: { flexDirection: "row", gap: 6 },
  /** The name and the credits: grey boxes, not buttons (MESITA-5200). */
  info: { height: 56, borderRadius: radius.xl, backgroundColor: colors.fill, alignItems: "center" },
  nameBox: { flex: 1, flexDirection: "row", gap: space.sm, paddingLeft: 6, paddingRight: 10 },
  name: { flex: 1 },
  // The name box's width when shown (MESITA-5213: "make place and credits the same size if shown").
  // At the left, not the center (MESITA-5243).
  credits: { flex: 1, justifyContent: "center", alignItems: "flex-start", paddingHorizontal: space.md },
  note: { padding: space.lg },
});
