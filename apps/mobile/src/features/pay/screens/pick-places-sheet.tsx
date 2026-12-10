import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, TextInput, View } from "react-native";
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { colors, pressedStyle, radius, searchMapStyle, space } from "@/theme";

import { matchPlaces, type BidPlace } from "../bids";
import { placeWhere } from "../places";
import { PlacePhoto } from "./photo";

/** PICK PLACES (Pato's mockup, 2026-12-09, MESITA-6543): a tall sheet over
 *  Send a bid, never a page of its own. A grab bar, the title, "N picked"
 *  and ✕; a search; a map of the places that take bids, a pin and a name
 *  tag each, with a "Select all N" pill; then the list, a heart on the
 *  places the guest saved. No categories and no "add nearby" or "add
 *  saved" buttons. Done · N places returns to Send a bid. The places are
 *  the server's (consumer-bids-list): active, in pesos, Payments › Bids on,
 *  Stripe charging. */
export function PickPlacesSheet({
  open,
  places,
  picked,
  max,
  at,
  onToggle,
  onSet,
  onClose,
}: {
  open: boolean;
  places: BidPlace[];
  picked: ReadonlySet<string>;
  /** The server's bid_config.max_places: a bid goes to at most this many. */
  max: number;
  at: { lat: number; lng: number } | null;
  onToggle: (id: string) => void;
  onSet: (ids: string[]) => void;
  onClose: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  const shown = useMemo(() => matchPlaces(places, query), [places, query]);
  const pinned = shown.filter((p) => p.lat !== null && p.lng !== null);
  const region = useMemo(() => regionOf(pinned, at), [pinned, at]);
  const toggle = (id: string) => {
    if (!picked.has(id) && picked.size >= max) {
      toast(t("bids.pick.max", { count: max }));
      return;
    }
    onToggle(id);
  };
  const allOn = shown.length > 0 && shown.slice(0, max).every((p) => picked.has(p.place_id));
  const selectAll = () => {
    if (allOn) {
      onSet([]);
      return;
    }
    if (shown.length > max) toast(t("bids.pick.max", { count: max }));
    onSet(shown.slice(0, max).map((p) => p.place_id));
  };

  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.scrim}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.sheet, { marginTop: insets.top + space.xl, paddingBottom: insets.bottom + space.sm }]} accessibilityViewIsModal>
          <View style={styles.grab} />
          <View style={styles.head}>
            <View style={styles.headWords}>
              <Text role="title">{t("bids.pick.title")}</Text>
              <Text role="small" tone="muted">{t("bids.pick.picked", { count: picked.size })}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={({ pressed }) => [styles.close, pressed && pressedStyle]}>
              <Icon strokeWidth={2.25} name="x" size={20} />
            </Pressable>
          </View>
          <View style={styles.searchBox}>
            <Icon strokeWidth={2.25} name="search" size={16} color={colors.muted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={t("bids.pick.search")}
              accessibilityLabel={t("bids.pick.search")}
              placeholderTextColor={colors.muted}
              style={styles.search}
              autoCorrect={false}
            />
          </View>
          <FlatList
            data={shown}
            keyExtractor={(p) => p.place_id}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              <View style={styles.mapBox} accessibilityLabel={t("bids.pick.map")}>
                {open && region ? (
                  <MapView
                    provider={PROVIDER_GOOGLE}
                    style={StyleSheet.absoluteFill}
                    customMapStyle={searchMapStyle}
                    initialRegion={region}
                    toolbarEnabled={false}
                    moveOnMarkerPress={false}
                  >
                    {pinned.map((p) => (
                      <Marker
                        key={`${p.place_id}-${picked.has(p.place_id) ? 1 : 0}`}
                        coordinate={{ latitude: p.lat as number, longitude: p.lng as number }}
                        anchor={{ x: 0.5, y: 1 }}
                        tracksViewChanges={false}
                        onPress={() => toggle(p.place_id)}
                        zIndex={picked.has(p.place_id) ? 2 : 1}
                      >
                        <MapPin place={p} on={picked.has(p.place_id)} />
                      </Marker>
                    ))}
                  </MapView>
                ) : (
                  <View style={[StyleSheet.absoluteFill, styles.mapWait]} />
                )}
                {shown.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: allOn }}
                    onPress={selectAll}
                    style={({ pressed }) => [styles.allPill, pressed && pressedStyle]}
                  >
                    <Icon strokeWidth={2.5} name={allOn ? "x" : "check"} size={14} color={colors.onInk} />
                    <Text role="label" tone="onInk">{allOn ? t("bids.pick.clearAll") : t("bids.pick.selectAll", { count: Math.min(shown.length, max) })}</Text>
                  </Pressable>
                ) : null}
              </View>
            }
            ListEmptyComponent={<Text role="body" tone="muted" style={styles.empty}>{t(query.trim() ? "bids.pick.noMatch" : "bids.pick.none")}</Text>}
            renderItem={({ item }) => <PlaceRow place={item} on={picked.has(item.place_id)} onPress={() => toggle(item.place_id)} />}
            contentContainerStyle={styles.list}
          />
          <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.done, pressed && pressedStyle]}>
            <Text role="strong" tone="onInk">{t("bids.pick.done", { count: picked.size })}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/** A pin with its name tag: blue when picked, black otherwise. */
function MapPin({ place, on }: { place: BidPlace; on: boolean }) {
  return (
    <View style={styles.pinWrap}>
      <View style={[styles.tag, on && styles.tagOn]}>
        <Text role="caption" tone={on ? "onBid" : "ink"} numberOfLines={1} style={styles.tagText}>{place.name ?? "·"}</Text>
      </View>
      <View style={[styles.dot, { backgroundColor: on ? colors.bid : colors.mapPin }]} />
    </View>
  );
}

/** One place in the list: the photo, the name (a heart if saved), where it
 *  is, and the tick. */
function PlaceRow({ place, on, onPress }: { place: BidPlace; on: boolean; onPress: () => void }) {
  const t = useT();
  const where = placeWhere(place);
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={`${place.name ?? ""}${place.saved ? `, ${t("bids.pick.saved")}` : ""}${where ? `, ${where}` : ""}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && pressedStyle]}
    >
      <PlacePhoto place={place} size={40} />
      <View style={styles.rowWords}>
        <View style={styles.nameLine}>
          <Text role="strong" numberOfLines={1} style={styles.name}>{place.name ?? ""}</Text>
          {place.saved ? <Icon name="heart-filled" size={14} color={colors.premier} /> : null}
        </View>
        {where ? <Text role="small" tone="muted" numberOfLines={1}>{where}</Text> : null}
      </View>
      <View style={[styles.tick, on && styles.tickOn]}>
        {on ? <Icon strokeWidth={3} name="check" size={14} color={colors.onBid} /> : null}
      </View>
    </Pressable>
  );
}

/** The map's first view: every pin in sight, else the guest's point. */
function regionOf(pins: BidPlace[], at: { lat: number; lng: number } | null) {
  if (pins.length === 0) return at ? { latitude: at.lat, longitude: at.lng, latitudeDelta: 0.05, longitudeDelta: 0.05 } : null;
  const lats = pins.map((p) => p.lat as number);
  const lngs = pins.map((p) => p.lng as number);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max(0.01, (maxLat - minLat) * 1.4),
    longitudeDelta: Math.max(0.01, (maxLng - minLng) * 1.4),
  };
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.scoreScrim },
  // The tall sheet: from just under the status bar to the bottom.
  sheet: { flex: 1, backgroundColor: colors.paper, borderTopLeftRadius: radius["2xl"], borderTopRightRadius: radius["2xl"], overflow: "hidden" },
  grab: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border, marginTop: space.sm },
  head: { flexDirection: "row", alignItems: "center", paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.sm, gap: space.md },
  headWords: { flex: 1, gap: 2 },
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  searchBox: { marginHorizontal: space.lg, marginBottom: space.sm, flexDirection: "row", alignItems: "center", gap: space.sm, height: 44, paddingHorizontal: space.md, borderRadius: radius.xl, backgroundColor: colors.fill },
  search: { flex: 1, height: 44, color: colors.ink },
  list: { paddingBottom: space.lg },
  mapBox: { height: 220, marginHorizontal: space.lg, marginBottom: space.sm, borderRadius: radius.xl, overflow: "hidden", backgroundColor: colors.mapWait },
  mapWait: { backgroundColor: colors.mapWait },
  allPill: { position: "absolute", left: space.sm, bottom: space.sm, flexDirection: "row", alignItems: "center", gap: space.xs, height: 32, paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.ink },
  pinWrap: { alignItems: "center", maxWidth: 140 },
  tag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.md, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.border },
  tagOn: { backgroundColor: colors.bid, borderColor: colors.bid },
  tagText: { maxWidth: 128 },
  dot: { width: 12, height: 12, borderRadius: 6, marginTop: 2, borderWidth: 2, borderColor: colors.paper },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  rowWords: { flex: 1, gap: 2 },
  nameLine: { flexDirection: "row", alignItems: "center", gap: space.xs },
  name: { flexShrink: 1 },
  tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  tickOn: { backgroundColor: colors.bid, borderColor: colors.bid },
  empty: { paddingHorizontal: space.lg, paddingVertical: space.lg },
  done: { marginHorizontal: space.lg, marginTop: space.sm, height: 52, borderRadius: radius.xl, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
});
