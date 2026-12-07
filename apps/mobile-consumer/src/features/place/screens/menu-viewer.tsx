import { Image } from "expo-image";
import * as WebBrowser from "expo-web-browser";
import { useT } from "@/lib/i18n/useT";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { drivePreviewUrl } from "@/generated/shared/lib/menu-url";
import type { PlaceDetail } from "@/generated/shared/place-detail";
import { colors, space } from "@/theme";
import { openExternal } from "@/lib/open-external";

import { menuMeta, nutritionLine } from "./menu-copy";

type Menu = PlaceDetail["products"]["menu"][number];

/** The menu image's height at 100%. */
const IMAGE_HEIGHT = 480;

/** The address a PDF or Drive menu is read at in the app: a Drive menu only
 *  through its /preview viewer, and only https. Null: open it outside. */
function inAppUrl(menu: Menu): string | null {
  const url = menu.kind === "drive" ? drivePreviewUrl(menu.url) : menu.url.trim();
  return url && /^https:\/\//i.test(url) ? url : null;
}

/** The phone's in-app browser over Mesita; where it cannot open, outside. */
async function viewInApp(url: string): Promise<void> {
  try {
    await WebBrowser.openBrowserAsync(url, { presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET });
  } catch {
    await openExternal(url);
  }
}

/** A stored menu leaves the app only as a web page (the web's safe links):
 *  any other scheme in the row is never handed to the phone. */
async function openOutside(url: string): Promise<void> {
  const clean = url.trim();
  if (/^https?:\/\//i.test(clean)) await openExternal(clean);
}

/** One stored menu: its name, the place, and the file. */
export function MenuViewer({ menu, placeName }: { menu: Menu; placeName: string }) {
  const t = useT();
  const [zoom, setZoom] = useState(1);
  const [failed, setFailed] = useState(false);
  const [stageWidth, setStageWidth] = useState(0);
  const nutrition = nutritionLine(menu.nutrition);
  const zoomable = menu.kind === "image" && !failed;
  const inApp = menu.kind === "image" ? null : inAppUrl(menu);
  return (
    <View style={styles.fill}>
      <View style={styles.head}>
        <View style={styles.words}>
          <Text role="strong" numberOfLines={1}>{menu.name || "Menu"}</Text>
          <Text role="caption" tone="muted" numberOfLines={1}>{placeName}</Text>
          {nutrition ? <Text role="caption" numberOfLines={1}>{nutrition}</Text> : null}
          <Text role="caption" tone="muted" numberOfLines={1}>{menuMeta(menu.kind, menu.pages)}</Text>
        </View>
        <Pressable accessibilityRole="link" accessibilityLabel="Open externally" onPress={() => void openOutside(menu.url)} style={styles.open}>
          <Text role="label">Open</Text>
        </Pressable>
      </View>
      {zoomable ? (
        // ZOOM SIZES THE IMAGE (MESITA-5994): a scaled transform kept the
        // layout box, so a zoomed menu was clipped and could not be panned.
        // The image is laid out at the zoom's size inside a scroll each way,
        // the same on iPhone and Android (the ScrollView's own zoom is
        // iPhone only).
        <ScrollView
          style={styles.fill}
          contentContainerStyle={styles.stage}
          bounces={false}
          onLayout={(e) => setStageWidth(e.nativeEvent.layout.width)}
        >
          <ScrollView horizontal bounces={false} contentContainerStyle={styles.stageRow}>
            <Image
              source={menu.url}
              contentFit="contain"
              style={{ width: Math.max(0, stageWidth - space.md * 2) * zoom, height: IMAGE_HEIGHT * zoom }}
              onError={() => setFailed(true)}
            />
          </ScrollView>
        </ScrollView>
      ) : inApp ? (
        // A PDF OR A DRIVE MENU, READ IN THE APP (the web's PdfPane and its
        // Drive /preview frame): the phone's own in-app browser shows it over
        // Mesita and Done comes back here. A Drive link with no preview (a
        // folder, a share page) and anything not https is never opened in it.
        <View style={styles.missing}>
          <Text role="body" tone="muted">{t("place.menu.pricesDiffer")}</Text>
          <Pressable accessibilityRole="button" onPress={() => void viewInApp(inApp)} style={styles.view}>
            <Text role="strong" tone="onInk">View menu</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.missing}>
          <Text role="body" tone="muted">{t("place.menu.pricesDiffer")}</Text>
          <Pressable accessibilityRole="link" onPress={() => void openOutside(menu.url)}>
            <Text role="label">Open full</Text>
          </Pressable>
        </View>
      )}
      {/* The price caveat on every menu, the web's MenuViewer (MESITA-6052). */}
      {zoomable ? (
        <View style={styles.caveat}>
          <Text role="body" tone="muted">{t("place.menu.pricesDiffer")}</Text>
        </View>
      ) : null}
      {zoomable ? (
        <View style={styles.zoom}>
          <Pressable accessibilityRole="button" accessibilityLabel="Zoom out" disabled={zoom <= 0.75} onPress={() => setZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))} style={styles.zoomBtn}>
            <Text role="strong">−</Text>
          </Pressable>
          <Text role="caption" tone="muted">{`${Math.round(zoom * 100)}%`}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Zoom in" disabled={zoom >= 2.5} onPress={() => setZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))} style={styles.zoomBtn}>
            <Text role="strong">+</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  head: { flexDirection: "row", alignItems: "center", gap: space.sm, padding: space.md, backgroundColor: colors.paper },
  words: { flex: 1, gap: 2 },
  open: { minHeight: 44, justifyContent: "center", paddingHorizontal: space.sm },
  stage: { flexGrow: 1, justifyContent: "center", padding: space.md },
  stageRow: { flexGrow: 1, alignItems: "center", justifyContent: "center" },
  missing: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md, padding: space.lg },
  view: { minHeight: 48, borderRadius: 24, paddingHorizontal: space.xl, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  caveat: { paddingHorizontal: space.md, paddingTop: space.sm, backgroundColor: colors.paper },
  zoom: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.md, padding: space.sm, backgroundColor: colors.paper },
  zoomBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
});
