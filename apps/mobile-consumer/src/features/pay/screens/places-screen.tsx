import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, radius, space } from "@/theme";

import { distanceWords, orderPlaces, packageBonuses, passesShow, PREPAY_TILE_NAMES, PREPAY_TILES, sellsVoucher, type PayPlace, type PayShow } from "../places";
import { PlacePhoto } from "./photo";

/** PREPAY CREDITS, OFFER FIRST (Pato, 2026-11-29, MESITA-5194, the web's
 *  PlaceList): Small · Medium · Big once, as tiles (no Welcome), then the search and a plain
 *  list of places. Pay Bill has no list: its tile opens the QR. Buying stays
 *  on the web, so the tiles here show the offer and a row opens the place. */
export function PlacesSheet({
  open,
  places,
  loading,
  failed,
  onClose,
  onPick,
  onRetry,
}: {
  open: boolean;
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
    const q = query.trim().toLowerCase();
    const list = places.filter((p) => passesShow(p, show) && (!q || (p.name ?? "").toLowerCase().includes(q)));
    // Nearest first; by name when no row has a distance (no location).
    return orderPlaces(list, list.some((p) => p.distance_m !== null));
  }, [places, query, show]);
  const bonuses = useMemo(() => packageBonuses(places), [places]);

  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.sheet, { paddingTop: insets.top }]}>
        <View style={styles.head}>
          <Text role="title" style={styles.title}>Prepay Credits</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.close}>
            <Icon strokeWidth={2.25} name="x" size={24} />
          </Pressable>
        </View>
        <OfferTiles bonuses={bonuses} />
        <View style={styles.tools}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search a place"
            placeholderTextColor={colors.muted}
            style={styles.search}
            autoCorrect={false}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Filters" onPress={() => setFilters(true)} style={styles.filter}>
            <Text role="strong">Filters</Text>
          </Pressable>
        </View>
        <Filters open={filters} show={show} onShow={setShow} onClose={() => setFilters(false)} />
        <View style={styles.banner}>
          <Text role="small" style={{ color: colors.testBannerInk }}>Test mode. No real money is moving, and the offers are fake.</Text>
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
          ItemSeparatorComponent={Separator}
          renderItem={({ item }) => <PrepayRow place={item} onPick={onPick} />}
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

/** THE OFFER, ONCE (MESITA-5194): Small · Medium · Big in one row, each its
 *  name and bonus. */
function OfferTiles({ bonuses }: { bonuses: number[] }) {
  return (
    <View style={styles.tiles} accessibilityLabel="The offer at every place">
      {PREPAY_TILES.map((key, i) => {
        const pct = bonuses[i] ?? 0;
        return (
          <View key={key} style={styles.tile}>
            <Text role="label">{PREPAY_TILE_NAMES[i]}</Text>
            <Text role="strong" numberOfLines={1}>{pct > 0 ? `+${pct}% Bonus` : "No bonus"}</Text>
          </View>
        );
      })}
    </View>
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

/** A place, one row, the one button: photo, name, distance, ›. A place that
 *  sells nothing says so instead of a distance. */
function PrepayRow({ place, onPick }: { place: PayPlace; onPick: (id: string) => void }) {
  const name = place.name ?? "A Mesita place";
  const sells = sellsVoucher(place);
  const meta = sells ? distanceWords(place.distance_m) : "No offers";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={meta ? `${name}, ${meta}` : name}
      onPress={() => onPick(place.place_id)}
      style={[styles.row, !sells && styles.rowOff]}
    >
      <PlacePhoto place={place} />
      <View style={styles.nameText}>
        <Text role="strong" numberOfLines={1}>{name}</Text>
        {meta ? <Text role="small" tone="muted" numberOfLines={1}>{meta}</Text> : null}
      </View>
      <Icon strokeWidth={2.25} name="chevron-right" size={20} color={colors.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.paper },
  head: { height: 56, flexDirection: "row", alignItems: "center", paddingLeft: space.lg },
  title: { flex: 1 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  tiles: { flexDirection: "row", gap: space.sm, marginHorizontal: space.lg, marginBottom: space.sm },
  tile: { flex: 1, minHeight: 64, alignItems: "center", justifyContent: "center", gap: 2, paddingHorizontal: space.xs, borderRadius: radius.xl, backgroundColor: colors.bonusLow },
  tools: { flexDirection: "row", alignItems: "center", gap: space.sm, marginHorizontal: space.lg, marginBottom: space.sm },
  search: { flex: 1, minHeight: 44, borderRadius: radius.xl, backgroundColor: colors.fill, paddingHorizontal: space.md, color: colors.ink },
  filter: { minHeight: 44, justifyContent: "center", paddingHorizontal: space.sm },
  banner: { backgroundColor: colors.testBanner, paddingHorizontal: space.lg, paddingVertical: space.md },
  group: { paddingHorizontal: space.lg, paddingTop: space.md },
  choice: { minHeight: 48, marginHorizontal: space.md, paddingHorizontal: space.md, borderRadius: radius.xl, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  choiceOn: { backgroundColor: colors.fill },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: colors.border },
  dotOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  row: { minHeight: 64, flexDirection: "row", alignItems: "center", paddingHorizontal: space.lg, gap: space.md },
  rowOff: { opacity: 0.6 },
  nameText: { flex: 1, gap: 2 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  note: { padding: space.lg },
});
