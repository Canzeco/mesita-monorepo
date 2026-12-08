import * as Crypto from "expo-crypto";
import * as Location from "expo-location";
import { useEffect, useEffectEvent, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Alert, AppState, Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { Window } from "@/components/window";
import { useGate } from "@/features/auth";
import { useErrorCopy } from "@/lib/error-copy";
import { trackEvent } from "@/lib/track";
import { colors, disabledOpacity, maxFontSizeMultiplier, pressedStyle, radius, type } from "@/theme";

import { pinToDrop, type SavedPin } from "../api";
import { PinPicker } from "../components/pin-picker";
import { findDevice, HERE } from "../device";
import { useActiveLocation } from "../location-context";
import { DISTRITO_TEC, type Point } from "../model";
import {
  PinsFullError,
  useHereName,
  useLocationSearch,
  useRemovePin,
  useResolveLocation,
  useSavePin,
  useSavedPins,
} from "../queries";
import { useT } from "@/lib/i18n/useT";

type Device = "idle" | "asking" | "denied" | "failed";
/** How the guest chose, for location_gate_chosen (the web's lastChoiceSource). */
type ChoiceSource = "device" | "saved" | "pin";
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
  // The pin step, new (entry null) or editing a saved pin (the web's Edit).
  const [pinMode, setPinMode] = useState<{ entry: SavedPin | null } | null>(null);
  const [input, setInput] = useState("");
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  // Google bills Autocomplete per session: one token until a pick.
  const [sessionToken, setSessionToken] = useState(() => Crypto.randomUUID());
  // With no point yet the search leans on Distrito Tec, in Monterrey (the
  // web's MONTERREY_CENTER).
  const search = useLocationSearch(input, sessionToken, member, location ?? DISTRITO_TEC);
  const resolve = useResolveLocation(sessionToken);
  const pins = useSavedPins(member);
  const save = useSavePin();
  const remove = useRemovePin();
  const failed = resolve.error ?? search.error ?? save.error ?? remove.error;
  const copy = useErrorCopy(failed);

  const done = (point: Point, name: string, source: ChoiceSource = "device") => {
    setAdding(false);
    // Measured (MESITA-4542): the first point this guest ever chose, and how.
    if (location === null) trackEvent("location_gate_chosen", { source });
    choose({ ...point, name });
    onDone();
  };

  // Asked at the moment of use, never at launch. Approximate is enough. A
  // guest who turned Location on in Settings since is not sent back there.
  const locate = async () => {
    setDevice("asking");
    try {
      const now = await Location.getForegroundPermissionsAsync();
      if (!now.granted) {
        if (device === "denied") {
          setDevice("denied");
          return void Linking.openSettings();
        }
        const { granted } = await Location.requestForegroundPermissionsAsync();
        if (!granted) return setDevice("denied");
      }
      const { coords } = await findDevice();
      done({ lat: coords.latitude, lng: coords.longitude }, HERE);
    } catch {
      setDevice("failed");
    }
  };

  // Back from Settings with Location on: the row stops saying it is off.
  const recheck = useEffectEvent(async () => {
    if (device !== "denied") return;
    const { granted } = await Location.getForegroundPermissionsAsync().catch(() => ({ granted: false }));
    if (granted) setDevice("idle");
  });
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void recheck();
    });
    return () => sub.remove();
  }, []);

  const askRemove = (pin: SavedPin) =>
    Alert.alert(t("home.location.removeTitle", { name: pin.name }), t("home.location.removeBody"), [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          remove.mutate(pin.id);
          setPinMode(null);
        },
      },
    ]);

  const here = location?.name === HERE;
  // "Current location" names its area under the fix, as the web's useHere.
  const hereName = useHereName(here ? location : null);
  // Full only when no pin can make room: eight the guest named (or the
  // active one), as the web's evictionFor.
  const listFull = pinToDrop(pins.data ?? [], location) === undefined;
  return (
    <Window title={pinMode !== null ? undefined : "Location"} label="Location" onClose={() => {
      setAdding(false);
      onDone();
    }}>
      {pinMode !== null ? (
        <PinPicker
          camera={location ?? DISTRITO_TEC}
          listFull={listFull}
          entry={pinMode.entry}
          onBack={() => setPinMode(null)}
          onSaved={(point, name) => done(point, name, "pin")}
          onRemove={askRemove}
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
        {input.trim().length >= 2 ? (
          (search.data ?? []).length === 0 ? (
            search.isError && !search.isFetching && !search.waiting ? null : (
              <Text role="body" tone="muted" style={styles.error}>
                {search.isFetching || search.waiting ? t("home.location.searching") : t("home.location.noMatches")}
              </Text>
            )
          ) : (search.data ?? []).map((s) => (
            <LocationRow
              key={s.placeId}
              icon="map-pin"
              title={s.mainText}
              line={s.secondaryText ?? null}
              busy={resolve.isPending && resolve.variables === s.placeId}
              onPress={() =>
                resolve.mutate(s.placeId, {
                  // The pick ends this search's billing session; the next
                  // keystroke starts a new one.
                  onSettled: () => setSessionToken(Crypto.randomUUID()),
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
              line={here && hereName && HELP[device] === undefined ? hereName : t(HELP[device] ?? "home.location.shareHint")}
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
                onPress={() => done(pin, pin.name, "saved")}
                trailing={
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${pin.name}`}
                    hitSlop={8}
                    disabled={remove.isPending}
                    onPress={() => setPinMode({ entry: pin })}
                    style={({ pressed }) => [styles.trailing, pressed && pressedStyle]}
                    testID="edit-location"
                  >
                    <Icon strokeWidth={2.25} name="pencil" size={16} color={colors.muted} />
                  </Pressable>
                }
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
                onPress={() => setPinMode({ entry: null })}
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
            {failed instanceof PinsFullError ? t("home.location.listFull") : copy.offline ? t("app.error.offline") : copy.message}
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
  /** A control after the row, outside its button (the web's Edit). */
  trailing?: ReactNode;
};

function LocationRow({ icon, title, line, alert = false, busy = false, disabled = false, chosen = false, onPress, testID, trailing }: RowProps) {
  const row = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, line].filter(Boolean).join(". ")}
      accessibilityState={{ selected: chosen, busy, disabled }}
      disabled={busy || disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.row, trailing ? styles.rowBeside : null, disabled && styles.off, pressed && pressedStyle]}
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
  if (!trailing) return row;
  return (
    <View style={styles.withTrailing}>
      <View style={styles.flex}>{row}</View>
      {trailing}
    </View>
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
  input: { letterSpacing: 0, ...type.small, flex: 1, color: colors.ink },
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
  flex: { flex: 1 },
  // The line under a row with a trailing control runs under both.
  rowBeside: { borderBottomWidth: 0 },
  withTrailing: { flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderColor: colors.border },
  trailing: { width: 44, height: 44, marginRight: 4, alignItems: "center", justifyContent: "center", borderRadius: 22 },
});
