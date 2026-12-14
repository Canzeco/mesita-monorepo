import * as Location from "expo-location";
import { useEffect, useEffectEvent, useState } from "react";
import { AppState, Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { Window } from "@/components/window";
import { trackEvent } from "@/lib/track";
import { colors, pressedStyle } from "@/theme";

import { useGate } from "@/features/auth";

import { cityOf, MONTERREY } from "../cities";
import { CitiesList } from "../components/cities-list";
import { SaveAddress } from "../components/save-address";
import { ADDRESS_WORD, SavedAddressesList } from "../components/saved-addresses-list";
import { findDevice, HERE } from "../device";
import { useActiveLocation } from "../location-context";
import { type Point } from "../model";
import { type SavedAddress } from "../saved-addresses";
import { useHereName } from "../queries";
import { useT } from "@/lib/i18n/useT";

type Device = "idle" | "asking" | "denied" | "failed";
/** How the guest chose, for location_gate_chosen (the web's lastChoiceSource). */
type ChoiceSource = "device" | "city" | "saved";
// Catalog keys (MESITA-5833).
const HELP: Partial<Record<Device, string>> = {
  denied: "home.location.deniedHint",
  failed: "home.location.failedHint",
};

/** Where Home looks from: the phone's own place, the guest's saved addresses
 *  (MESITA-6914, signed in only) or one of the web's cities (MESITA-6569). A
 *  saved address is a point, like Current location; a city is a circle
 *  (MESITA-6912). "Save an address" opens the window's second step. */
export function LocationScreen({ onDone }: { onDone: () => void }) {
  const t = useT();
  const { location, choose } = useActiveLocation();
  const { member } = useGate();
  const [device, setDevice] = useState<Device>("idle");
  const [saving, setSaving] = useState(false);

  const done = (point: Point, name: string, source: ChoiceSource, savedId?: string) => {
    // Measured (MESITA-4542): the first point this guest ever chose, and how.
    if (location === null) trackEvent("location_gate_chosen", { source });
    choose(savedId ? { ...point, name, savedId } : { ...point, name });
    onDone();
  };
  const pickSaved = (a: SavedAddress) => done({ lat: a.lat, lng: a.lng }, t(ADDRESS_WORD[a.kind]), "saved", a.id);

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
      done({ lat: coords.latitude, lng: coords.longitude }, HERE, "device");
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

  const here = location?.name === HERE;
  // "Current location" names its area under the fix, as the web's useHere.
  const hereName = useHereName(here ? location : null);
  if (saving) {
    return (
      <Window title="Location" label="Location" onClose={onDone}>
        <SaveAddress origin={location ?? MONTERREY} onBack={() => setSaving(false)} onSaved={pickSaved} />
      </Window>
    );
  }
  return (
    <Window title="Location" label="Location" onClose={onDone}>
      <ScrollView>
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
        <SavedAddressesList
          member={member}
          chosenId={location?.savedId ?? null}
          onPick={pickSaved}
          onRenamed={(a) => {
            if (a.id === location?.savedId) choose({ lat: a.lat, lng: a.lng, name: t(ADDRESS_WORD[a.kind]), savedId: a.id });
          }}
          onAdd={() => setSaving(true)}
        />
        <CitiesList
          cityId={cityOf(location)?.id ?? null}
          onPick={(c) => done({ lat: c.lat, lng: c.lng }, c.name, "city")}
        />
      </ScrollView>
    </Window>
  );
}

type RowProps = {
  icon: IconName;
  title: string;
  line: string | null;
  alert?: boolean;
  busy?: boolean;
  chosen?: boolean;
  onPress: () => void;
  testID?: string;
};

function LocationRow({ icon, title, line, alert = false, busy = false, chosen = false, onPress, testID }: RowProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, line].filter(Boolean).join(". ")}
      accessibilityState={{ selected: chosen, busy }}
      disabled={busy}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.row, pressed && pressedStyle]}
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
});
