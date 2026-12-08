import * as Crypto from "expo-crypto";
import * as Location from "expo-location";
import { useRef, useState, type ComponentRef } from "react";
import { Alert, Linking, Pressable, StyleSheet, TextInput, View } from "react-native";
import MapView, { PROVIDER_GOOGLE } from "react-native-maps";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, maxFontSizeMultiplier, pressedStyle, radius, searchMapStyle, shadow, space } from "@/theme";

import type { SavedPin } from "../api";
import { findDevice } from "../device";
import { START_ZOOM, type Region } from "../search-map";
import type { Point } from "../model";
import { PinsFullError, useReverseGeocodePin, useSavePin } from "../queries";
import { useT } from "@/lib/i18n/useT";

/** One-tap names (the web's QUICK_NAMES, MESITA-2945); typing still wins. */
const QUICK_NAMES = ["Home", "Work", "Gym", "Family"] as const;

/** A saved pin reopens close in (the web's SAVED_PIN_ZOOM). */
const SAVED_PIN_ZOOM = 16;

/** The guest places a pin by panning the map under it, instead of only
 *  searching an address (MESITA-5388, web's PinPicker: drop or drag a pin
 *  anywhere, never only an autocomplete result). The map's centre IS the
 *  pin, as on the web: it never moves, the map does. */
export function PinPicker({
  camera,
  listFull,
  onBack,
  onSaved,
  entry = null,
  onRemove,
}: {
  /** Where the map opens. */
  camera: Point;
  /** A new pin has no room: eight named pins and none to drop. */
  listFull: boolean;
  onBack: () => void;
  onSaved: (point: Point, name: string) => void;
  /** EDIT A SAVED PIN (the web's PinPicker "edit" mode): the map opens on
   *  it, close in, its name in the field; Save moves or renames it in
   *  place and goes back, keeping whatever Home searches from now. */
  entry?: SavedPin | null;
  /** Edit's Remove. */
  onRemove?: (pin: SavedPin) => void;
}) {
  const t = useT();
  const editing = entry !== null;
  const mapRef = useRef<ComponentRef<typeof MapView>>(null);
  const [moving, setMoving] = useState(false);
  const [point, setPoint] = useState<Point>(entry ? { lat: entry.lat, lng: entry.lng } : camera);
  const [nameEdited, setNameEdited] = useState(entry?.named === true);
  const [nameFocused, setNameFocused] = useState(false);
  const [name, setName] = useState(entry?.named ? entry.name : "");
  const [locating, setLocating] = useState(false);
  const geocode = useReverseGeocodePin(point, !moving);
  const save = useSavePin();
  const saveCopy = useErrorCopy(save.error);

  const suggestedName = geocode.data?.suggestedName ?? null;
  const formattedAddress = geocode.data?.formattedAddress ?? null;
  // The guest's own text while typed or focused; Google's suggestion only
  // until then (the web's pin-picker reducer).
  const shownName = nameEdited || nameFocused ? name : suggestedName ?? "";
  const typeName = (value: string) => {
    setName(value);
    setNameEdited(value.trim() !== "");
  };
  // Settled with no address (Google has none here, or the lookup failed)
  // says so, instead of looking forever.
  const street = moving || geocode.isPending || geocode.isFetching ? t("home.pin.finding") : formattedAddress ?? t("home.pin.noAddress");

  const findMe = async () => {
    setLocating(true);
    try {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (!granted) {
        Alert.alert(t("home.pin.deniedTitle"), t("home.pin.deniedLine"), [
          { text: t("home.pin.cancel"), style: "cancel" },
          { text: t("home.pin.openSettings"), onPress: () => void Linking.openSettings() },
        ]);
        return;
      }
      const { coords } = await findDevice();
      mapRef.current?.animateToRegion({ latitude: coords.latitude, longitude: coords.longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 }, 300);
    } catch {
      // No fix: the pin stays where it is.
    } finally {
      setLocating(false);
    }
  };

  const finalName = (nameEdited ? name.trim() : "") || suggestedName || "Saved location";
  // Editing a pin already on the list never needs room.
  const full = !editing && (listFull || save.error instanceof PinsFullError);
  const disabled = moving || geocode.isFetching || save.isPending || (full && !save.isSuccess);

  const save_ = () => {
    const pin: SavedPin = {
      id: entry?.id ?? Crypto.randomUUID(),
      lat: point.lat,
      lng: point.lng,
      name: finalName,
      line: formattedAddress,
      nameEdited,
      suggestedName,
    };
    save.mutate(pin, { onSuccess: () => (editing ? onBack() : onSaved(point, finalName)) });
  };

  return (
    <View style={styles.page} testID="pin-picker">
      <View style={styles.titleRow}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.back}>
          <Icon strokeWidth={2.25} name="chevron-left" size={20} />
        </Pressable>
        <Text role="strong" numberOfLines={1} style={styles.title}>{entry ? `Edit ${entry.name}` : "Set the spot"}</Text>
      </View>
      <View style={styles.mapBox} accessibilityLabel="Map. Move it to place the pin" testID="pin-picker-map">
        <MapView
          ref={mapRef}
          provider={PROVIDER_GOOGLE}
          style={StyleSheet.absoluteFill}
          customMapStyle={searchMapStyle}
          initialCamera={{ center: { latitude: point.lat, longitude: point.lng }, zoom: editing ? SAVED_PIN_ZOOM : START_ZOOM, heading: 0, pitch: 0 }}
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
              {street}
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
            onFocus={() => {
              setNameFocused(true);
              if (!nameEdited) setName(suggestedName ?? "");
            }}
            onBlur={() => setNameFocused(false)}
            onChangeText={typeName}
            selectTextOnFocus
            placeholder="Saved location"
            placeholderTextColor={colors.muted}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            maxLength={40}
            autoCorrect={false}
            testID="pin-picker-name"
            style={styles.input}
          />
        </View>
        <View style={styles.chips}>
          {QUICK_NAMES.map((n) => {
            const on = nameEdited && name.trim() === n;
            return (
              <Pressable
                key={n}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => typeName(n)}
                style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && pressedStyle]}
              >
                <Text role="caption" tone={on ? "onInk" : undefined}>
                  {n}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {full ? (
          <Text role="caption" tone="muted">
            {t("home.location.listFull")}
          </Text>
        ) : save.isError ? (
          <Text role="caption" tone="danger">
            {saveCopy.offline ? t("app.error.offline") : saveCopy.message}
          </Text>
        ) : null}
        <Button label="Save" busy={save.isPending} disabled={disabled} onPress={save_} testID="pin-picker-save" />
        {entry && onRemove ? <Button label="Remove" kind="quiet" disabled={save.isPending} onPress={() => onRemove(entry)} testID="pin-picker-remove" /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.sm, paddingTop: space.sm, paddingBottom: space.sm },
  title: { flex: 1 },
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
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.xs, marginTop: -space.xs },
  chip: { height: 32, paddingHorizontal: space.sm, justifyContent: "center", borderWidth: 1, borderColor: colors.border, borderRadius: radius.full, backgroundColor: colors.paper },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  input: { letterSpacing: 0, height: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, paddingHorizontal: space.sm, color: colors.ink },
});
