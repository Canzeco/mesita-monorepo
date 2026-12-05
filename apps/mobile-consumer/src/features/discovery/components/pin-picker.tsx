import * as Crypto from "expo-crypto";
import * as Location from "expo-location";
import { useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import MapView, { PROVIDER_GOOGLE } from "react-native-maps";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { colors, maxFontSizeMultiplier, radius, searchMapStyle, shadow, space } from "@/theme";

import type { SavedPin } from "../api";
import { START_ZOOM, type Region } from "../search-map";
import type { Point } from "../model";
import { useReverseGeocodePin, useSavePin } from "../queries";
import { useT } from "@/lib/i18n/useT";

/** The guest places a pin by panning the map under it, instead of only
 *  searching an address (MESITA-5388, web's PinPicker: drop or drag a pin
 *  anywhere, never only an autocomplete result). The map's centre IS the
 *  pin, as on the web: it never moves, the map does. */
export function PinPicker({
  camera,
  listFull,
  onBack,
  onSaved,
}: {
  /** Where the map opens. */
  camera: Point;
  /** A new pin has no room: eight named pins and none to drop. */
  listFull: boolean;
  onBack: () => void;
  onSaved: (point: Point, name: string) => void;
}) {
  const t = useT();
  const mapRef = useRef<ComponentRef<typeof MapView>>(null);
  const [moving, setMoving] = useState(false);
  const [point, setPoint] = useState<Point>(camera);
  const [nameEdited, setNameEdited] = useState(false);
  const [name, setName] = useState("");
  const [locating, setLocating] = useState(false);
  const geocode = useReverseGeocodePin(point, !moving);
  const save = useSavePin();

  const suggestedName = geocode.data?.suggestedName ?? null;
  const formattedAddress = geocode.data?.formattedAddress ?? null;
  const shownName = nameEdited ? name : suggestedName ?? "";
  const street = moving ? null : formattedAddress ?? (geocode.isFetching ? null : t("home.pin.finding"));

  const findMe = async () => {
    setLocating(true);
    try {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (!granted) return;
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      mapRef.current?.animateToRegion({ latitude: coords.latitude, longitude: coords.longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 }, 300);
    } catch {
      // No fix: the pin stays where it is.
    } finally {
      setLocating(false);
    }
  };

  const finalName = (nameEdited ? name.trim() : "") || suggestedName || "Saved location";
  const disabled = moving || save.isPending || (listFull && !save.isSuccess);

  const save_ = () => {
    const pin: SavedPin = {
      id: Crypto.randomUUID(),
      lat: point.lat,
      lng: point.lng,
      name: finalName,
      line: formattedAddress,
      nameEdited,
      suggestedName,
    };
    save.mutate(pin, { onSuccess: () => onSaved(point, finalName) });
  };

  return (
    <View style={styles.page} testID="pin-picker">
      <View style={styles.titleRow}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.back}>
          <Icon strokeWidth={2.25} name="chevron-left" size={20} />
        </Pressable>
        <Text role="strong">Set the spot</Text>
      </View>
      <View style={styles.mapBox} accessibilityLabel="Map. Move it to place the pin" testID="pin-picker-map">
        <MapView
          ref={mapRef}
          provider={PROVIDER_GOOGLE}
          style={StyleSheet.absoluteFill}
          customMapStyle={searchMapStyle}
          initialCamera={{ center: { latitude: camera.lat, longitude: camera.lng }, zoom: START_ZOOM, heading: 0, pitch: 0 }}
          onRegionChange={() => setMoving(true)}
          onRegionChangeComplete={(next: Region) => {
            setMoving(false);
            setPoint({ lat: next.latitude, lng: next.longitude });
          }}
        />
        <View pointerEvents="none" style={[styles.pinWrap, moving && styles.pinLifted]}>
          <Icon name="map-pin" size={36} strokeWidth={1.5} color={colors.ink} />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Use my location"
          onPress={() => void findMe()}
          style={styles.locate}
        >
          {locating ? <Spinner /> : <Icon strokeWidth={2.25} name="navigation" size={16} color={colors.ink} />}
        </Pressable>
      </View>
      <View style={styles.controls}>
        <View style={styles.addressRow}>
          <View style={styles.disc}>
            <Icon strokeWidth={2.25} name="map-pin" size={16} color={colors.onInk} />
          </View>
          <View style={styles.addressWords}>
            <Text role="label" numberOfLines={1}>
              {street ?? t("home.pin.finding")}
            </Text>
            <Text role="caption" tone="muted" numberOfLines={1}>
              {t("home.pin.adjust")}
            </Text>
          </View>
        </View>
        <View style={styles.nameField}>
          <Text role="caption" tone="muted">
            Name
          </Text>
          <TextInput
            value={shownName}
            onFocus={() => setNameEdited(false)}
            onChangeText={(v) => {
              setNameEdited(true);
              setName(v);
            }}
            placeholder="Saved location"
            placeholderTextColor={colors.muted}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            maxLength={40}
            autoCorrect={false}
            testID="pin-picker-name"
            style={styles.input}
          />
        </View>
        {save.isError ? (
          <Text role="caption" tone="danger">
            Couldn&apos;t keep this spot on this device
          </Text>
        ) : listFull ? (
          <Text role="caption" tone="muted">
            8 saved · remove one first
          </Text>
        ) : null}
        <Button label="Save" busy={save.isPending} disabled={disabled} onPress={save_} testID="pin-picker-save" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.sm, paddingTop: space.sm, paddingBottom: space.sm },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  mapBox: { height: 320, overflow: "hidden" },
  pinWrap: { position: "absolute", top: "50%", left: "50%", marginLeft: -18, marginTop: -36 },
  pinLifted: { transform: [{ translateY: -6 }] },
  locate: {
    position: "absolute",
    right: space.sm,
    bottom: space.sm,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.paper,
    boxShadow: shadow.elev,
  },
  controls: { gap: space.md, padding: space.lg },
  addressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius["2xl"],
    paddingHorizontal: space.sm,
    paddingVertical: space.sm,
  },
  disc: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 18, backgroundColor: colors.ink },
  addressWords: { flex: 1, gap: 2 },
  nameField: { gap: space.xs },
  input: { height: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, paddingHorizontal: space.sm, color: colors.ink },
});
