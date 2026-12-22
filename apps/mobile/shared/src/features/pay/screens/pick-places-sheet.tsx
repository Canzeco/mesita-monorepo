import { useMemo, useState } from "react";
import { FlatList, Keyboard, Pressable, StyleSheet, TextInput, View } from "react-native";
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { TaskHeader } from "@/components/task-header";
import { Icon } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { buttonHeight, colors, disabledOpacity, pressedStyle, radius, searchMapStyle, space } from "@/theme";

import { canPick, matchPlaces, type BidPlace, type BidSize } from "../bids";
import { placeWhere } from "../places";
import { PlacePhoto } from "./photo";

/** PICK PLACES (MESITA-6543; the canvas Pato approved, MESITA-6779): a page
 *  over Bid Credits. A search; a map of the places that take bids, a dot and
 *  a name tag each, with a "Select all N" pill; "N picked" and the most it
 *  allows; then the list, a heart on the places the guest saved. Searching
 *  hides the map, counts the results and shows the typed words in bold.
 *  Done · N places returns to Bid Credits. The places are the server's
 *  (consumer-bids-list): active, in pesos or dollars, Payments › Bids on,
 *  Stripe charging; Bid Credits passes only those in the bid's currency
 *  (MESITA-6773). A place with no bids left for the picked size (MESITA-7662)
 *  is drawn faint, says so, cannot be picked and is left out of Select all. */
export function PickPlacesSheet({
  open,
  places,
  picked,
  size,
  min,
  max,
  at,
  onToggle,
  onSet,
  onClose,
}: {
  open: boolean;
  places: BidPlace[];
  picked: ReadonlySet<string>;
  /** The size of the bid: a place with none left for it cannot be picked. */
  size: BidSize;
  /** The server's bid_config.min_places: a bid goes to at least this many. */
  min: number;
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
  const [focused, setFocused] = useState(false);
  const searching = focused || query.trim() !== "";
  const stopSearch = () => {
    setQuery("");
    setFocused(false);
    Keyboard.dismiss();
  };
  const shown = useMemo(() => matchPlaces(places, query), [places, query]);
  const pinned = shown.filter((p) => p.lat !== null && p.lng !== null);
  const region = useMemo(() => regionOf(pinned, at), [pinned, at]);
  const pickable = useMemo(() => shown.filter((p) => canPick(p, size)), [shown, size]);
  const toggle = (id: string) => {
    const place = places.find((p) => p.place_id === id);
    if (place && !canPick(place, size) && !picked.has(id)) {
      toast(t("bids.pick.full"));
      return;
    }
    if (!picked.has(id) && picked.size >= max) {
      toast(t("bids.pick.max", { count: max }));
      return;
    }
    onToggle(id);
  };
  const allOn = pickable.length > 0 && pickable.slice(0, max).every((p) => picked.has(p.place_id));
  const selectAll = () => {
    if (allOn) {
      onSet([]);
      return;
    }
    if (pickable.length > max) toast(t("bids.pick.max", { count: max }));
    onSet(pickable.slice(0, max).map((p) => p.place_id));
  };

  return (
    <Sheet open={open} onClose={onClose} flush>
      <TaskHeader inSheet title={t("bids.pick.title")} back={onClose} />
      <View style={styles.page}>
        <View style={styles.searchLine}>
          <View style={[styles.searchBox, searching && styles.searchOn]}>
            <Icon strokeWidth={2.25} name="search" size={18} color={colors.muted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder={t("bids.pick.search")}
              accessibilityLabel={t("bids.pick.search")}
              placeholderTextColor={colors.muted}
              style={styles.search}
              autoCorrect={false}
            />
            {query ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t("bids.pick.clear")} hitSlop={12} onPress={() => setQuery("")}>
                <Icon strokeWidth={2.25} name="x" size={18} color={colors.muted} />
              </Pressable>
            ) : null}
          </View>
          {searching ? (
            <Pressable accessibilityRole="button" onPress={stopSearch} hitSlop={8} style={({ pressed }) => [styles.cancel, pressed && pressedStyle]}>
              <Text role="strong" tone="bid">{t("bids.pick.cancel")}</Text>
            </Pressable>
          ) : null}
        </View>
        <FlatList
          data={shown}
          keyExtractor={(p) => p.place_id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ListHeaderComponent={
            <View style={styles.above}>
              {searching ? null : (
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
                        key={`${p.place_id}-${picked.has(p.place_id) ? 1 : 0}-${canPick(p, size) ? 1 : 0}`}
                        coordinate={{ latitude: p.lat as number, longitude: p.lng as number }}
                        anchor={{ x: 0.5, y: 1 }}
                        tracksViewChanges={false}
                        onPress={() => toggle(p.place_id)}
                        zIndex={picked.has(p.place_id) ? 2 : 1}
                      >
                        <MapPin place={p} on={picked.has(p.place_id)} off={!canPick(p, size)} />
                      </Marker>
                    ))}
                  </MapView>
                ) : (
                  <View style={[StyleSheet.absoluteFill, styles.mapWait]} />
                )}
                {pickable.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: allOn }}
                    onPress={selectAll}
                    style={({ pressed }) => [styles.allPill, pressed && pressedStyle]}
                  >
                    <Icon strokeWidth={2.5} name={allOn ? "x" : "check"} size={14} color={colors.onInk} />
                    <Text role="label" tone="onInk">{allOn ? t("bids.pick.clearAll") : t("bids.pick.selectAll", { count: Math.min(pickable.length, max) })}</Text>
                  </Pressable>
                ) : null}
              </View>
              )}
              <View style={styles.counts}>
                <Text role="paySmall" style={styles.grow}>{searching ? t("bids.pick.results", { count: shown.length }) : t("bids.pick.picked", { count: picked.size })}</Text>
                <Text role="small" tone="muted">{searching ? t("bids.pick.picked", { count: picked.size }) : t("bids.pick.leastMost", { min, max })}</Text>
              </View>
            </View>
          }
          ListEmptyComponent={<Text role="body" tone="muted" style={styles.empty}>{t(query.trim() ? "bids.pick.noMatch" : "bids.pick.none")}</Text>}
          renderItem={({ item, index }) => (
            <PlaceRow place={item} words={query.trim()} on={picked.has(item.place_id)} off={!canPick(item, size)} first={index === 0} last={index === shown.length - 1} onPress={() => toggle(item.place_id)} />
          )}
          contentContainerStyle={styles.list}
        />
      </View>
      <View style={[styles.foot, { paddingBottom: insets.bottom + space.md }]}>
        <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.done, pressed && pressedStyle]}>
          <Text role="payLine" tone="onBid">{t("bids.pick.done", { count: picked.size })}</Text>
        </Pressable>
        <Text role="caption" tone="muted" style={styles.wins}>{t("bids.firstGets")}</Text>
      </View>
    </Sheet>
  );
}

/** The name, the typed words in bold while searching. */
function Name({ name, words }: { name: string; words: string }) {
  const at = words ? name.toLowerCase().indexOf(words.toLowerCase()) : -1;
  if (!words) return <Text role="payLine" numberOfLines={1} style={styles.name}>{name}</Text>;
  if (at < 0) return <Text role="body" numberOfLines={1} style={styles.name}>{name}</Text>;
  return (
    <Text role="body" numberOfLines={1} style={styles.name}>
      {name.slice(0, at)}
      <Text role="payLine">{name.slice(at, at + words.length)}</Text>
      {name.slice(at + words.length)}
    </Text>
  );
}

/** A dot with its name tag: blue when picked, white otherwise, faint when
 *  the place has no bids left for the size. */
function MapPin({ place, on, off }: { place: BidPlace; on: boolean; off: boolean }) {
  return (
    <View style={[styles.pinWrap, off && !on && styles.off]}>
      <View style={[styles.tag, on && styles.tagOn]}>
        <Text role="caption" tone={on ? "onBid" : "ink"} numberOfLines={1} style={styles.tagText}>{place.name ?? "·"}</Text>
      </View>
      <View style={[styles.dot, { backgroundColor: on ? colors.bid : colors.mapPin }]} />
    </View>
  );
}

/** One place in the list: the photo, the name (a heart if saved), where it
 *  is, and the tick. A place with no bids left for the size is faint, says
 *  so in place of where it is, and has no tick. */
function PlaceRow({ place, words, on, off, first, last, onPress }: { place: BidPlace; words: string; on: boolean; off: boolean; first: boolean; last: boolean; onPress: () => void }) {
  const t = useT();
  const full = off && !on;
  const where = full ? t("bids.pick.full") : placeWhere(place);
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on, disabled: full }}
      accessibilityLabel={`${place.name ?? ""}${place.saved ? `, ${t("bids.pick.saved")}` : ""}${where ? `, ${where}` : ""}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, first && styles.rowFirst, last && styles.rowLast, pressed && pressedStyle]}
    >
      <View style={full && styles.off}>
        <PlacePhoto place={place} size={40} />
      </View>
      <View style={[styles.rowWords, full && styles.off]}>
        <View style={styles.nameLine}>
          <Name name={place.name ?? ""} words={words} />
          {place.saved ? <Icon name="heart-filled" size={14} color={colors.premier} /> : null}
        </View>
        {where ? <Text role="small" tone="muted" numberOfLines={1}>{where}</Text> : null}
      </View>
      {full ? null : (
        <View style={[styles.tick, on && styles.tickOn]}>
          {on ? <Icon strokeWidth={3} name="check" size={14} color={colors.onBid} /> : null}
        </View>
      )}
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
  page: { flex: 1, gap: space.md, paddingTop: space.lg, backgroundColor: colors.page },
  grow: { flex: 1 },
  searchLine: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg },
  searchBox: { flex: 1, height: 44, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: 2, borderColor: colors.paper, backgroundColor: colors.paper },
  searchOn: { borderColor: colors.bid },
  search: { flex: 1, height: 40, color: colors.ink },
  cancel: { minHeight: 44, justifyContent: "center" },
  list: { paddingHorizontal: space.lg, paddingBottom: space.lg },
  above: { gap: space.md, paddingBottom: space.md },
  mapBox: { height: 200, borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.mapWait },
  mapWait: { backgroundColor: colors.mapWait },
  allPill: { position: "absolute", left: space.md, bottom: space.md, flexDirection: "row", alignItems: "center", gap: space.xs, height: buttonHeight.small, paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.payBill },
  counts: { flexDirection: "row", alignItems: "center", gap: space.md },
  pinWrap: { alignItems: "center", maxWidth: 140 },
  tag: { paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.full, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.border },
  tagOn: { backgroundColor: colors.bid, borderColor: colors.bid },
  tagText: { maxWidth: 124 },
  dot: { width: 12, height: 12, borderRadius: radius.full, marginTop: 2, borderWidth: 2, borderColor: colors.paper },
  row: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: colors.fill, backgroundColor: colors.paper },
  rowFirst: { borderTopWidth: 0, borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md },
  rowLast: { borderBottomLeftRadius: radius.md, borderBottomRightRadius: radius.md },
  rowWords: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: "row", alignItems: "center", gap: space.xs },
  name: { flexShrink: 1 },
  tick: { width: 24, height: 24, borderRadius: radius.full, borderWidth: 2, borderColor: colors.ringRest, alignItems: "center", justifyContent: "center" },
  tickOn: { backgroundColor: colors.bid, borderColor: colors.bid },
  empty: { paddingVertical: space.lg },
  off: { opacity: disabledOpacity },
  foot: { gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.md, backgroundColor: colors.paper, borderTopWidth: 1, borderTopColor: colors.border },
  done: { height: buttonHeight.main, borderRadius: radius.full, backgroundColor: colors.bid, alignItems: "center", justifyContent: "center" },
  wins: { textAlign: "center" },
});
