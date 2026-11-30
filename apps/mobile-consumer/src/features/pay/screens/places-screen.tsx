import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { colors, radius, space } from "@/theme";

import { orderPlaces, placeBonuses, PREPAY_TILE_NAMES, PREPAY_TILES, type PayDoor, type PayPlace } from "../places";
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
  return (
    <View style={styles.who}>
      <PlacePhoto place={place} size={48} />
      <View style={styles.name}>
        <Text role="strong" numberOfLines={2}>{name}</Text>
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
              <Text role="strong" style={{ color: colors.onBuyDeep }}>Buy Credits</Text>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" accessibilityLabel={`Pay bill at ${name}`} onPress={() => onPay(place.place_id)} style={[styles.btn, styles.pay]}>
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
      {/* The rates as a plain table (MESITA-5246), a dash for one it does
          not sell, then one Buy Credits button. */}
      {sellsAny ? (
        <>
          <View style={styles.rates} accessibilityLabel={`Bonus at ${name}`}>
            {PREPAY_TILES.map((key, i) => {
              const pct = bonuses[i];
              const off = pct === null || pct === undefined;
              return (
                <View key={key} style={[styles.rate, i > 0 ? styles.rateSplit : null]}>
                  <Text role="small" tone="muted">{PREPAY_TILE_NAMES[i]}</Text>
                  <Text role={off ? "body" : "numeric"} tone={off ? "muted" : undefined} style={off ? undefined : styles.rateOn}>{off ? "–" : `+${pct}%`}</Text>
                </View>
              );
            })}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Buy credits at ${name}`} onPress={() => onPick(place.place_id)} style={[styles.btn, styles.buy]}>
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
  // 12px off the sides, between cards and inside a card (MESITA-5249).
  list: { padding: space.md, gap: space.md },
  groundGrey: { backgroundColor: colors.fill },
  // No border: the grey ground is the contrast (MESITA-5249).
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], padding: space.md, gap: space.md },
  who: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.md },
  name: { flex: 1 },
  credits: { alignItems: "flex-end" },
  rates: { flexDirection: "row", borderTopWidth: 1, borderColor: colors.border, paddingTop: space.md },
  rate: { flex: 1, alignItems: "center" },
  rateSplit: { borderLeftWidth: 1, borderColor: colors.border },
  rateOn: { color: colors.good },
  acts: { flexDirection: "row", gap: space.sm },
  // A card's button: 52px, a full touch target.
  btn: { height: 52, borderRadius: radius["3xl"], flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm },
  buy: { backgroundColor: colors.buyDeep },
  // The smaller one, at Pay's left (MESITA-5249).
  buySide: { backgroundColor: colors.buyDeep, paddingHorizontal: space.lg },
  // Pay, the big one: sky with a faint ink ring (MESITA-5200).
  pay: { flex: 1, backgroundColor: colors.payBill, borderWidth: 1.5, borderColor: colors.payRing },
  note: { padding: space.lg },
});
