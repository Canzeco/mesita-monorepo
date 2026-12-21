import * as Location from "expo-location";
import { useEffect, useEffectEvent, useState } from "react";
import { AppState, Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, type IconName } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { colors, pressedStyle, radius, space } from "@/theme";

import { useGate } from "@/features/auth";

import { cityOf } from "../cities";
import { CitiesList } from "../components/cities-list";
import { LocationCard } from "../components/location-card";
import { ADDRESS_WORD, SavedAddressesList } from "../components/saved-addresses-list";
import { findDevice, HERE } from "../device";
import { useHereName } from "../queries";
import { useChooseLocation } from "../use-choose-location";
import { useT } from "@/lib/i18n/useT";
import { SPLIT_POINT_BAR } from "../families";

type Device = "idle" | "asking" | "denied" | "failed";
// Catalog keys (MESITA-5833).
const HELP: Partial<Record<Device, string>> = {
  denied: "home.location.deniedHint",
  failed: "home.location.failedHint",
};

/** THE LOCATION PAGE (MESITA-6940, Pato: "location should actually not be a
 *  modal but its own page"): where Home looks from, in three cards on the
 *  page's grey. Current location and the guest's saved addresses
 *  (MESITA-6914, signed in only) are points; a city is a pre-saved circle
 *  (MESITA-6912). "Save an address" opens its own page. */
export function LocationScreen({ onDone, onAdd }: { onDone: () => void; onAdd: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { location, choose, pick, pickSaved } = useChooseLocation();
  const { member } = useGate();
  const [device, setDevice] = useState<Device>("idle");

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
      pick({ lat: coords.latitude, lng: coords.longitude }, HERE, "device");
      onDone();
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
  // "Current location" names its area under the fix, as the deleted web guest app's useHere.
  const hereName = useHereName(here ? location : null);
  return (
    <ScrollView style={styles.page} contentContainerStyle={[styles.content, { paddingBottom: space.xl + insets.bottom }]}>
      <LocationCard title={t("home.location.cardCurrent")} lens={t(SPLIT_POINT_BAR ? "home.location.lensPoint" : "home.location.lensCity")}>
        <LocationRow
          icon="map-pin"
          title={device === "asking" ? t("home.label.locating2") : here ? HERE : t("home.label.useMyLocation")}
          line={here && hereName && HELP[device] === undefined ? hereName : t(HELP[device] ?? "home.location.shareHint")}
          alert={HELP[device] !== undefined}
          busy={device === "asking"}
          chosen={here}
          onPress={() => void locate()}
          testID="use-device"
        />
      </LocationCard>
      <SavedAddressesList
        member={member}
        chosenId={location?.savedId ?? null}
        onPick={(a) => {
          pickSaved(a);
          onDone();
        }}
        onRenamed={(a) => {
          if (a.id === location?.savedId) choose({ lat: a.lat, lng: a.lng, name: t(ADDRESS_WORD[a.kind]), savedId: a.id });
        }}
        onAdd={onAdd}
      />
      <CitiesList
        cityId={cityOf(location)?.id ?? null}
        from={location ?? null}
        onPick={(c) => {
          pick({ lat: c.lat, lng: c.lng }, c.name, "city");
          onDone();
        }}
      />
    </ScrollView>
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
        {busy ? <Spinner /> : <Icon strokeWidth={2.25} name={icon} size={16} color={chosen ? colors.onInk : colors.reserve} />}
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
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: space.md, gap: space.md },
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.fill,
  },
  disc: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.paper },
  discOn: { backgroundColor: colors.ink },
  words: { flex: 1, gap: 2 },
});
