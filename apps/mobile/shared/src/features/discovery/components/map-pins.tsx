import { Platform, StyleSheet, View } from "react-native";
import { Marker } from "react-native-maps";

import { Text } from "@/components/text";
import { colors, radius, text, weight } from "@/theme";

import { cardOffers, type CatalogPlace } from "../model";
import { labelWidth, LABEL_LEFT } from "../search-map";

// SEARCH'S MAP PINS: the place discs and dots and their names, drawn by
// search-screen.tsx on the map.

/** `red`: Premier, or it sells credits (Pato, MESITA-7136). A dot has no card, so only Premier reddens it. */
export type Pin = { id: string; lat: number; lng: number; name: string | null; red: boolean; dot: boolean };

/** A place whose pin is red: Premier, or credits on sale. */
export const isRed = (place: CatalogPlace) => place.isPremier || cardOffers(place).length > 0;

export function pinsOf(places: readonly CatalogPlace[], dots: readonly { id: string; lat: number; lng: number; premier: boolean }[]): Pin[] {
  const fromCards = places.flatMap((place) =>
    place.lat !== null && place.lng !== null
      ? [{ id: place.id, lat: place.lat, lng: place.lng, name: place.name, red: isRed(place), dot: false }]
      : [],
  );
  const seen = new Set(fromCards.map((pin) => pin.id));
  const extra = dots
    .filter((dot) => !seen.has(dot.id))
    .map((dot) => ({ id: dot.id, lat: dot.lat, lng: dot.lng, name: null, red: dot.premier, dot: true }));
  return [...fromCards, ...extra];
}

/** A pin: the web's 7-radius disc with a 1.25 white stroke centred on its
 *  edge, in a 44 tap pad, or a 3-radius dot nobody taps. The selected pin is
 *  the same colour, larger (MESITA-7136: it was purple, a fourth colour). The
 *  key carries the size and colour, so either change redraws the marker. */
export function PlaceMarker({ pin, selected, onPress }: { pin: Pin; selected: boolean; onPress: () => void }) {
  const fill = pin.red ? colors.mapOffer : colors.mapPin;
  // The web's stacking: dot 1, red dot 2, pin 10, red pin 11, you 100, selected 200.
  const z = selected ? 200 : pin.dot ? (pin.red ? 2 : 1) : pin.red ? 11 : 10;
  const pad = pin.dot ? 12 : 44;
  return (
    <Marker
      key={`${pin.id}-${selected ? "on" : "off"}-${pin.red ? "red" : "ink"}`}
      coordinate={{ latitude: pin.lat, longitude: pin.lng }}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={false}
      zIndex={z}
      tappable={Platform.OS !== "ios" && !pin.dot}
      onPress={pin.dot || Platform.OS === "ios" ? undefined : onPress}
    >
      <View style={[pinStyles.pad, { width: pad, height: pad }]}>
        <View style={[pin.dot ? pinStyles.dot : pinStyles.disc, selected && pinStyles.discOn, { backgroundColor: fill }]} />
      </View>
    </Marker>
  );
}

const HALO = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;

/** A pin's name, 9 right of its centre: ink over a white halo (the web's 2 px
 *  stroke and four 1 px shadows), its own marker so it takes no taps. */
export function PinName({ pin, selected }: { pin: Pin; selected: boolean }) {
  const title = pin.name ?? "";
  const width = LABEL_LEFT + labelWidth(title);
  const ink = selected ? pinStyles.pinNameOn : pinStyles.pinNameOff;
  return (
    <Marker
      key={`name-${pin.id}-${selected ? "on" : "off"}`}
      coordinate={{ latitude: pin.lat, longitude: pin.lng }}
      anchor={{ x: 0, y: 0.5 }}
      tracksViewChanges={false}
      tappable={false}
      // Android names take taps, so they sit under every pin there; on iPhone
      // they take none and float above, as the web's do.
      zIndex={Platform.OS === "ios" ? (selected ? 201 : 12) : 9}
    >
      <View style={[pinStyles.nameBox, { width, height: 16 }]} pointerEvents="none">
        {HALO.map(([x, y]) => (
          <Text key={`${x}${y}`} numberOfLines={1} style={[pinStyles.pinName, ink, pinStyles.halo, { left: LABEL_LEFT + x, top: y, width: labelWidth(title) }]}>
            {title}
          </Text>
        ))}
        <Text numberOfLines={1} style={[pinStyles.pinName, ink, { left: LABEL_LEFT, top: 0, width: labelWidth(title) }]}>
          {title}
        </Text>
      </View>
    </Marker>
  );
}

export const pinStyles = StyleSheet.create({
  pad: { alignItems: "center", justifyContent: "center" },
  // The web strokes on the edge, half out: r 7 + 0.625 and r 3 + 0.5.
  disc: { width: 15.25, height: 15.25, borderRadius: radius.full, borderWidth: 1.25, borderColor: colors.paper },
  discOn: { width: 22, height: 22, borderRadius: radius.full, borderWidth: 2 },
  dot: { width: 7, height: 7, borderRadius: radius.full, borderWidth: 1, borderColor: colors.paper },
  nameBox: {},
  halo: { color: colors.paper },
  // type-label, ink with a white halo (the web strokes 2 px white and shadows 1 px each way).
  pinName: {
    position: "absolute",
    ...text.label,
    textShadowColor: colors.paper,
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 2,
  },
  pinNameOn: { color: colors.mapLabelOn, fontWeight: weight.semibold },
  pinNameOff: { color: colors.mapLabelOff, fontWeight: weight.normal },
});
