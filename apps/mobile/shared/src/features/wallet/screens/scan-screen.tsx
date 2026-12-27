import { useQueryClient } from "@tanstack/react-query";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useIsFocused } from "expo-router";
import { useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { readPlaceCode } from "@/lib/place-code";
import { colors, pressedStyle, radius, space } from "@/theme";

import { addMyPlace, addRefusal, MY_PLACES_KEY } from "../my-places";

type Said = { key: string; retry: string | null; profile: boolean };

/** SCAN THE PLACE'S QR (Mesita Mini, MESITA-8063): scanning is the guest's
 *  yes, so the place is added at once and its card opens. Only a place's own
 *  code counts, rewards.mesita.ai/<place id>; any other says so and the camera
 *  stays on. Only Mini's route draws this, so only Mini carries expo-camera. */
export function ScanScreen({ onClose, onAdded, onProfile }: { onClose: () => void; onAdded: (placeId: string) => void; onProfile: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const focused = useIsFocused();
  const [permission, ask] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  // The camera reads the same code many times a second: one code, one try.
  const last = useRef<string | null>(null);
  const working = useRef(false);

  const add = async (placeId: string) => {
    working.current = true;
    setBusy(true);
    setSaid(null);
    try {
      const { place } = await addMyPlace(placeId, "scan");
      await client.invalidateQueries({ queryKey: MY_PLACES_KEY });
      onAdded(place.place_id);
    } catch (err) {
      const no = addRefusal(err);
      setSaid({ key: no.key, retry: no.retry ? placeId : null, profile: no.profile });
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  const read = (text: string) => {
    if (working.current || text === last.current) return;
    last.current = text;
    const placeId = readPlaceCode(text);
    if (placeId) void add(placeId);
    else setSaid({ key: "pay.mini.notAPlace", retry: null, profile: false });
  };

  const refused = permission !== null && !permission.granted;
  return (
    <View style={styles.page}>
      {permission?.granted && focused ? (
        <CameraView style={StyleSheet.absoluteFill} facing="back" enableTorch={torch} barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={({ data }) => read(data)} />
      ) : null}
      <View style={[styles.top, { paddingTop: insets.top + space.sm }]}>
        <RoundButton icon="x" label={t("app.label.close")} onPress={onClose} />
        {permission?.granted ? <RoundButton icon="zap" label={t(torch ? "pay.mini.lightOff" : "pay.mini.lightOn")} on={torch} onPress={() => setTorch((v) => !v)} /> : null}
      </View>
      <View style={styles.middle}>
        {refused ? null : <View style={styles.frame}>{busy ? <Spinner onInk /> : null}</View>}
      </View>
      <View style={[styles.foot, { paddingBottom: insets.bottom + space.xl }]}>
        <Text role="boxTitle" tone="onInk" accessibilityRole="header" style={styles.centered}>{t(refused ? "pay.mini.cameraOff" : "pay.mini.scanTitle")}</Text>
        <Text role="small" tone="onInk" accessibilityLiveRegion="polite" style={styles.centered}>{t(refused ? "pay.mini.cameraOffLine" : (said?.key ?? "pay.mini.scanLine"))}</Text>
        {refused ? (
          <Button label={t(permission.canAskAgain ? "pay.mini.allowCamera" : "pay.mini.openSettings")} onPress={() => (permission.canAskAgain ? void ask() : void Linking.openSettings())} />
        ) : said?.profile ? (
          <Button label={t("pay.mini.openProfile")} onPress={onProfile} />
        ) : said?.retry ? (
          <Button label={t("app.label.tryAgain")} onPress={() => said.retry && void add(said.retry)} />
        ) : null}
      </View>
    </View>
  );
}

function RoundButton({ icon, label, on = false, onPress }: { icon: "x" | "zap"; label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={onPress} style={({ pressed }) => [styles.round, on && styles.roundOn, pressed && pressedStyle]}>
      <Icon name={icon} size={20} strokeWidth={2.25} color={on ? colors.ink : colors.onInk} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.ink },
  top: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: space.lg },
  round: { width: 44, height: 44, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.scrim },
  roundOn: { backgroundColor: colors.paper },
  middle: { flex: 1, alignItems: "center", justifyContent: "center" },
  frame: { width: 220, height: 220, borderRadius: radius.panel, borderWidth: 3, borderColor: colors.onInk, alignItems: "center", justifyContent: "center" },
  foot: { paddingHorizontal: space.xl, paddingTop: space.lg, gap: space.md, backgroundColor: colors.ink },
  centered: { textAlign: "center" },
});
