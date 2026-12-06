import * as Crypto from "expo-crypto";
import * as Location from "expo-location";
import { useRef, useState, type ComponentRef } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { Window } from "@/components/window";
import { useGate } from "@/features/auth";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, disabledOpacity, maxFontSizeMultiplier, pressedStyle, radius, type } from "@/theme";

import { PinPicker } from "../components/pin-picker";
import { findDevice } from "../device-location";
import { useActiveLocation } from "../location-context";
import { DISTRITO_TEC, type Point } from "../model";
import { useLocationSearch, useResolveLocation, useSavePin, useSavedPins } from "../queries";
import { useT } from "@/lib/i18n/useT";

const HERE = "Current location";

type Device = "idle" | "asking" | "denied" | "failed";
// Catalog keys (MESITA-5833).
const HELP: Partial<Record<Device, string>> = {
  denied: "home.location.deniedHint",
  failed: "home.location.failedHint",
};

/** Where Home looks from: the phone's own place, or one typed in. */
export function LocationScreen({ onDone, onSignIn }: { onDone: () => void; onSignIn: () => void }) {
  const t = useT();
  const member = useGate().member;
  const { location, choose } = useActiveLocation();
  const [device, setDevice] = useState<Device>("idle");
  const [adding, setAdding] = useState(false);
  // Alongside the search (MESITA-5388): the guest can drop a pin anywhere,
  // not only pick an autocomplete result. Its own full-screen step, like the
  // web's PinPicker.
  const [pinMode, setPinMode] = useState(false);
  const [input, setInput] = useState("");
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const [sessionToken] = useState(() => Crypto.randomUUID());
  const search = useLocationSearch(input, sessionToken, member);
  const resolve = useResolveLocation();
  const pins = useSavedPins(member);
  const save = useSavePin();
  const failed = resolve.error ?? search.error ?? save.error;
  const copy = useErrorCopy(failed);

  const done = (point: Point, name: string) => {
    setAdding(false);
    choose({ ...point, name });
    onDone();
  };

  // Asked at the moment of use, never at launch. Approximate is enough.
  const locate = async () => {
    if (device === "denied") return void Linking.openSettings();
    setDevice("asking");
    try {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (!granted) return setDevice("denied");
      const { coords } = await findDevice();
      done({ lat: coords.latitude, lng: coords.longitude }, HERE);
    } catch {
      setDevice("failed");
    }
  };

  const here = location?.name === HERE;
  const listFull = (pins.data?.length ?? 0) >= 8;
  return (
    <Window title={pinMode ? undefined : "Location"} label="Location" onClose={() => {
      setAdding(false);
      onDone();
    }}>
      {pinMode ? (
        <PinPicker
          camera={location ?? DISTRITO_TEC}
          listFull={listFull}
          onBack={() => setPinMode(false)}
          onSaved={done}
        />
      ) : (
      <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {member ? (
          <View style={styles.search}>
            <View style={styles.box}>
              <Icon strokeWidth={2.25} name="search" size={16} color={colors.muted} />
              <TextInput
                ref={field}
                accessibilityLabel="Search a location"
                placeholder={t("home.location.searchPlaceholder")}
                placeholderTextColor={colors.muted}
                maxFontSizeMultiplier={maxFontSizeMultiplier}
                value={input}
                onChangeText={setInput}
                autoCorrect={false}
                testID="location-input"
                style={styles.input}
              />
            </View>
            {adding ? (
              <Text role="caption" tone="muted" style={styles.adding} testID="adding-hint">
                {t("home.location.addingHint")}
              </Text>
            ) : null}
          </View>
        ) : null}
        {input.trim().length >= 3 ? (
          (search.data ?? []).length === 0 ? (
            <Text role="body" tone="muted" style={styles.error}>{search.isFetching ? t("home.location.searching") : t("home.location.noMatches")}</Text>
          ) : (search.data ?? []).map((s) => (
            <LocationRow
              key={s.placeId}
              icon="map-pin"
              title={s.mainText}
              line={s.secondaryText ?? null}
              busy={resolve.isPending && resolve.variables === s.placeId}
              onPress={() =>
                resolve.mutate(s.placeId, {
                  onSuccess: (point) => {
                    // A pick saves only while Add a location is on and the list has room.
                    if (!adding || listFull) return done(point, s.mainText);
                    const pin = {
                      id: Crypto.randomUUID(),
                      lat: point.lat,
                      lng: point.lng,
                      name: s.mainText,
                      line: s.secondaryText ?? null,
                    };
                    save.mutate(pin, { onSuccess: () => done(pin, pin.name) });
                  },
                })
              }
            />
          ))
        ) : (
          <>
            <LocationRow
              icon="navigation"
              title={device === "asking" ? "Locating…" : here ? HERE : "Use my location"}
              line={t(HELP[device] ?? "home.location.shareHint")}
              alert={HELP[device] !== undefined}
              busy={device === "asking"}
              chosen={here}
              onPress={() => void locate()}
              testID="use-device"
            />
            {(pins.data ?? []).map((pin) => (
              <LocationRow
                key={pin.id}
                icon="map-pin"
                title={pin.name}
                line={pin.line}
                chosen={location?.name === pin.name && location.lat === pin.lat && location.lng === pin.lng}
                onPress={() => done(pin, pin.name)}
              />
            ))}
            <LocationRow
              icon="map-pin"
              title={DISTRITO_TEC.name}
              line="Monterrey"
              chosen={location?.name === DISTRITO_TEC.name}
              onPress={() => done(DISTRITO_TEC, DISTRITO_TEC.name)}
              testID="distrito-tec"
            />
            {member ? (
              <LocationRow
                icon="mark"
                title="Add a location"
                line={listFull ? t("home.location.listFull") : t("home.location.addHint")}
                disabled={listFull}
                chosen={adding}
                onPress={() => {
                  // On: the search field takes the typing; a second tap turns it off.
                  setAdding(!adding);
                  if (!adding) field.current?.focus();
                }}
                testID="add-location"
              />
            ) : null}
            {member ? (
              <LocationRow
                icon="map-pin"
                title="Drop a pin on the map"
                line={listFull ? t("home.location.listFull") : t("home.location.pinHint")}
                onPress={() => setPinMode(true)}
                testID="add-location-pin"
              />
            ) : null}
            {member ? null : (
              <LocationRow
                icon="log-in"
                title={t("home.location.signInTitle")}
                line={t("home.location.signInLine")}
                onPress={onSignIn}
              />
            )}
          </>
        )}
        {failed ? (
          <Text role="caption" tone="danger" style={styles.error}>
            {copy.offline ? t("app.error.offline") : copy.message}
          </Text>
        ) : null}
      </ScrollView>
      )}
    </Window>
  );
}

type RowProps = {
  icon: IconName;
  title: string;
  line: string | null;
  alert?: boolean;
  busy?: boolean;
  disabled?: boolean;
  chosen?: boolean;
  onPress: () => void;
  testID?: string;
};

function LocationRow({ icon, title, line, alert = false, busy = false, disabled = false, chosen = false, onPress, testID }: RowProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, line].filter(Boolean).join(". ")}
      accessibilityState={{ selected: chosen, busy, disabled }}
      disabled={busy || disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.row, disabled && styles.off, pressed && pressedStyle]}
    >
      <View style={[styles.disc, chosen && styles.discOn]}>
        {busy ? <Spinner /> : <Icon strokeWidth={2.25} name={icon} size={16} color={chosen ? colors.onInk : colors.ink} />}
      </View>
      <View style={styles.words}>
        <Text role="label">{title}</Text>
        {line ? (
          <Text role="caption" tone={alert ? "danger" : "muted"}>
            {line}
          </Text>
        ) : null}
      </View>
      {chosen ? <Icon strokeWidth={2.25} name="check" size={16} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  search: { padding: 20, gap: 8 },
  adding: { paddingHorizontal: 4 },
  off: { opacity: disabledOpacity },
  box: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.xl,
  },
  input: { ...type.small, flex: 1, color: colors.ink },
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  disc: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 18, backgroundColor: colors.fill },
  discOn: { backgroundColor: colors.ink },
  words: { flex: 1, gap: 2 },
  error: { padding: 16 },
});
