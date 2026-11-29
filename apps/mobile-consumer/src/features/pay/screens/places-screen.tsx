import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, radius, space } from "@/theme";

import { DEFAULT_CURRENCY } from "@/generated/shared/lib/money";

import { hasCredits, orderPlaces, passesShow, prepayBonuses, PREPAY_HEADS, VOUCHERS, wholeMoney, type PayPlace, type PayShow } from "../places";
import { PlacePhoto } from "./photo";

type Kind = "prepay" | "pay";

export function PlacesSheet({
  kind,
  places,
  loading,
  failed,
  onClose,
  onPick,
  onRetry,
}: {
  kind: Kind | null;
  places: PayPlace[];
  loading: boolean;
  failed: boolean;
  onClose: () => void;
  onPick: (id: string) => void;
  onRetry?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<PayShow>("all");
  const [filters, setFilters] = useState(false);
  const rows = useMemo(() => {
    if (!kind) return [];
    const q = query.trim().toLowerCase();
    const list = places.filter((p) => passesShow(p, kind, show) && (!q || (p.name ?? "").toLowerCase().includes(q)));
    // Nearest first; by name when no row has a distance (no location).
    return orderPlaces(list, list.some((p) => p.distance_m !== null), kind);
  }, [kind, places, query, show]);

  return (
    <Modal visible={kind !== null} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.sheet, { paddingTop: insets.top }]}>
        <View style={styles.head}>
          <Text role="title" style={styles.title}>{kind === "prepay" ? "Prepay" : "Pay Bill"}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.close}>
            <Icon strokeWidth={2.25} name="x" size={24} />
          </Pressable>
        </View>
        <View style={styles.tools}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search a place"
            placeholderTextColor={colors.muted}
            style={styles.search}
            autoCorrect={false}
          />
          {kind === "prepay" ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Filters" onPress={() => setFilters(true)} style={styles.filter}>
              <Text role="strong">Filters</Text>
            </Pressable>
          ) : null}
        </View>
        <Filters
          open={filters && kind === "prepay"}
          show={show}
          onShow={setShow}
          onClose={() => setFilters(false)}
        />
        <View style={styles.banner}>
          <Text role="small" style={{ color: colors.testBannerInk }}>Test mode. No real money is moving, and the offers are fake.</Text>
        </View>
        {kind === "pay" ? <PayHeads /> : <PrepayHeads />}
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
          renderItem={({ item }) =>
            kind === "prepay" ? (
              <PrepayRow place={item} onPick={onPick} />
            ) : (
              <PayRow place={item} onPick={onPick} />
            )
          }
        />
      </View>
    </Modal>
  );
}

const PREPAY_SHOWS: { id: PayShow; label: string }[] = [
  { id: "all", label: "All places" },
  { id: "one", label: "Sells a prepayment" },
];
function Filters({
  open,
  show,
  onShow,
  onClose,
}: {
  open: boolean;
  show: PayShow;
  onShow: (id: PayShow) => void;
  onClose: () => void;
}) {
  const options = PREPAY_SHOWS;
  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose}>
      <View style={styles.sheet}>
        <View style={styles.head}>
          <Text role="title" style={styles.title}>Filters</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.close}>
            <Icon strokeWidth={2.25} name="x" size={24} />
          </Pressable>
        </View>
        <Text role="strong" tone="muted" style={styles.group}>Show</Text>
        {options.map((option) => (
          <Choice key={option.id} label={option.label} on={show === option.id} onPress={() => onShow(option.id)} />
        ))}
      </View>
    </Modal>
  );
}

function Choice({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={[styles.choice, on && styles.choiceOn]}>
      <Text role="strong">{label}</Text>
      <View style={[styles.dot, on && styles.dotOn]} />
    </Pressable>
  );
}

/** Welcome · Small · Medium · Big over the row's four circles, on the row's
 *  own insets (MESITA-5178). */
function PrepayHeads() {
  return (
    <View style={[styles.bar, styles.prepayBar]}>
      <Text role="caption" tone="onInk" style={styles.barName}>Place</Text>
      {PREPAY_HEADS.map((label) => (
        <Text key={label} role="caption" tone="onInk" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.barCell}>{label}</Text>
      ))}
    </View>
  );
}

/** Place, then Your Credits (MESITA-5179; Accepts Credits before). */
function PayHeads() {
  return (
    <View style={styles.bar}>
      <Text role="caption" tone="onInk" style={styles.barName}>Place</Text>
      <Text role="caption" tone="onInk" style={styles.payHead}>Your Credits</Text>
    </View>
  );
}

function PrepayRow({ place, onPick }: { place: PayPlace; onPick: (id: string) => void }) {
  const name = place.name ?? "A Mesita place";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={name} onPress={() => onPick(place.place_id)} style={styles.row}>
      <View style={styles.name}>
        <PlacePhoto place={place} />
        <Text role="label" numberOfLines={2} style={styles.nameText}>{name}</Text>
      </View>
      {VOUCHERS.map((key, i) => {
        const pct = prepayBonuses(place)[i] ?? 0;
        const on = pct > 0;
        return (
          <View key={key} style={[styles.bonus, { backgroundColor: on ? bonusColor(pct) : colors.fill }]}>
            <Text role="caption" tone={on && pct >= 50 ? "onInk" : on ? "ink" : "muted"}>{on ? `+${pct}%` : "–"}</Text>
          </View>
        );
      })}
    </Pressable>
  );
}

/** YOUR CREDITS (Pato, 2026-11-29, MESITA-5179, the web's PayRow): "Pay"
 *  over what the guest holds here, blue; no credits is a gray "Pay". It was
 *  Accepts Credits Yes or No. The row is still the one button. */
function PayRow({ place, onPick }: { place: PayPlace; onPick: (id: string) => void }) {
  const name = place.name ?? "A Mesita place";
  const amount = hasCredits(place) ? wholeMoney(place.available_cents ?? 0, place.currency ?? DEFAULT_CURRENCY) : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={amount ? `Pay at ${name}, ${amount} in credits` : `Pay at ${name}, no credits`}
      onPress={() => onPick(place.place_id)}
      style={styles.payRow}
    >
      <View style={styles.name}>
        <PlacePhoto place={place} />
        <Text role="label" numberOfLines={2} style={styles.nameText}>{name}</Text>
      </View>
      <View style={styles.offers}>
        <Cell amount={amount} />
      </View>
    </Pressable>
  );
}

function bonusColor(pct: number): string {
  if (pct >= 50) return colors.bonus60;
  if (pct >= 40) return colors.prepay;
  if (pct >= 20) return colors.bonus20;
  return colors.bonusLow;
}

/** "Pay" over the amount; 44 tall, at least 64 wide, wider for a long
 *  amount so it is never clipped (the web's PayCell). */
function Cell({ amount }: { amount: string | null }) {
  return (
    <View style={[styles.cell, { backgroundColor: amount ? colors.creditsYes : colors.fill }]}>
      {amount ? (
        <>
          <Text role="button" tone="onCredits">Pay</Text>
          <Text role="label" tone="onCredits" numberOfLines={1} style={styles.amount}>{amount}</Text>
        </>
      ) : (
        <Text role="label" tone="muted">Pay</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.paper },
  head: { height: 56, flexDirection: "row", alignItems: "center", paddingLeft: space.lg },
  title: { flex: 1 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  tools: { flexDirection: "row", alignItems: "center", gap: space.sm, marginHorizontal: space.lg, marginBottom: space.sm },
  search: { flex: 1, minHeight: 44, borderRadius: radius.xl, backgroundColor: colors.fill, paddingHorizontal: space.md, color: colors.ink },
  filter: { minHeight: 44, justifyContent: "center", paddingHorizontal: space.sm },
  banner: { backgroundColor: colors.testBanner, paddingHorizontal: space.lg, paddingVertical: space.md },
  group: { paddingHorizontal: space.lg, paddingTop: space.md },
  choice: { minHeight: 48, marginHorizontal: space.md, paddingHorizontal: space.md, borderRadius: radius.xl, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  choiceOn: { backgroundColor: colors.fill },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: colors.border },
  dotOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  bar: { flexDirection: "row", alignItems: "center", backgroundColor: colors.ink, paddingVertical: space.sm, paddingHorizontal: space.lg, gap: space.sm },
  barName: { flex: 1 },
  prepayBar: { paddingHorizontal: space.sm, gap: space.xs },
  barCell: { width: 44, textAlign: "center" },
  payHead: { width: 64, textAlign: "center" },
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", paddingHorizontal: space.sm, gap: space.xs },
  payRow: { minHeight: 72, flexDirection: "row", alignItems: "center", paddingHorizontal: space.lg, gap: space.lg },
  name: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.sm },
  nameText: { flex: 1 },
  bonus: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  offers: { flexDirection: "row", gap: space.lg },
  cell: { minWidth: 64, height: 44, paddingHorizontal: space.sm, borderRadius: radius.xl, alignItems: "center", justifyContent: "center" },
  amount: { fontVariant: ["tabular-nums"] },
  note: { padding: space.lg },
});
