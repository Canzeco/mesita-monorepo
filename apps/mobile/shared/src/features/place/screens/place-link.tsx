import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { openExternal } from "@/lib/open-external";
import { buttonHeight, colors, radius, space } from "@/theme";

import { linkKind } from "../links";

/** Open one of the place's links: safe kinds only, Maps asks first (links.ts). */
type OpenLink = (url: string) => void;

const OpenLinkContext = createContext<OpenLink | null>(null);

/** The place screen's one way out to a link. Outside the screen, the same
 *  rule without the Maps question. */
export function usePlaceLink(): OpenLink {
  const open = useContext(OpenLinkContext);
  return (
    open ??
    ((url: string) => {
      if (linkKind(url)) void openExternal(url);
    })
  );
}

/** Holds the Maps question (the web's MapsLeaveModal, MESITA-4448) and hands
 *  its screen the one opener. */
export function PlaceLinkProvider({ placeName, children }: { placeName: string | null; children: ReactNode }) {
  const [ask, setAsk] = useState<string | null>(null);
  const open = useCallback<OpenLink>((url) => {
    const kind = linkKind(url);
    if (kind === "maps") setAsk(url);
    else if (kind) void openExternal(url);
  }, []);
  const value = useMemo(() => open, [open]);
  return (
    <OpenLinkContext.Provider value={value}>
      {children}
      <MapsAsk url={ask} placeName={placeName} onClose={() => setAsk(null)} />
    </OpenLinkContext.Provider>
  );
}

/** "Open Google Maps?": the drawn card, never the OS alert (MESITA-5111).
 *  Open Google Maps leaves; Not now stays. */
function MapsAsk({ url, placeName, onClose }: { url: string | null; placeName: string | null; onClose: () => void }) {
  const t = useT();
  return (
    <Modal visible={url !== null} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.scrim}>
        <Pressable accessibilityRole="button" accessibilityLabel={t("place.label.notNow")} style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.card} accessibilityViewIsModal>
          <Text role="heading">{t("place.maps.title")}</Text>
          <Text role="small" tone="muted">{placeName ? t("place.maps.leaveTo", { place: placeName }) : t("place.maps.leave")}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (url) void openExternal(url);
              onClose();
            }}
            style={[styles.button, styles.primary]}
          >
            <Text role="strong" tone="onInk">{t("place.label.openGoogleMaps")}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.button}>
            <Text role="strong">{t("place.label.notNow")}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.scrim, justifyContent: "flex-end", padding: space.lg },
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], padding: space.lg, gap: space.sm },
  button: { minHeight: buttonHeight.main, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  primary: { backgroundColor: colors.ink, marginTop: space.sm },
});
