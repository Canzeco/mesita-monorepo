import { requireOptionalNativeModule } from "expo";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, radius, space } from "@/theme";

import type { MonitorFilter } from "./api";
import { exportCsv, exportFileName, type ExportKind } from "./export";

// THE NATIVE HALF IS OPTIONAL (MESITA-6360). expo-file-system writes the file
// and expo-sharing opens the system share sheet; both are native modules, so
// a build made before they were added has neither, and loading their JS there
// throws. The button asks for both natives first and is not drawn without
// them; the JS is loaded only on the first tap. Phones get Export with the
// next native build (MESITA-6409).
const CAN_SHARE = requireOptionalNativeModule("FileSystem") !== null && requireOptionalNativeModule("ExpoSharing") !== null;

/** Write the CSV to the cache and hand it to the share sheet. */
async function shareCsv(text: string, fileName: string): Promise<void> {
  const [{ File, Paths }, Sharing] = await Promise.all([import("expo-file-system"), import("expo-sharing")]);
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing is not available on this phone");
  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  await file.write(text);
  await Sharing.shareAsync(file.uri, { mimeType: "text/csv", UTI: "public.comma-separated-values-text", dialogTitle: fileName });
}

/** Export (the web's ExportButton, top right of a Monitor page): every row
 *  of the list as `mesita-<name>-YYYY-MM-DD.csv`, to the share sheet. */
export function ExportButton({
  placeId,
  kind,
  filter,
  name,
  timezone = "America/Mexico_City",
}: {
  placeId: string;
  kind: ExportKind;
  filter: MonitorFilter;
  /** The file's name, e.g. "visits". */
  name: string;
  /** The place's timezone, for a list whose read answers none (Views). */
  timezone?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!CAN_SHARE) return null;

  async function run() {
    setBusy(true);
    setError(null);
    try {
      await shareCsv(await exportCsv(placeId, kind, filter, timezone), exportFileName(name));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.col}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={busy ? "Exporting" : "Export"}
        accessibilityState={{ busy, disabled: busy }}
        disabled={busy}
        hitSlop={4}
        onPress={() => void run()}
        style={({ pressed }) => [styles.button, (pressed || busy) && styles.dim]}
      >
        <Icon name="download" size={14} />
        <Text role="button">{busy ? "Exporting…" : "Export"}</Text>
      </Pressable>
      {error ? (
        <Text role="caption" tone="danger" accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  col: { alignItems: "flex-end", gap: space.xs, maxWidth: 180 },
  // A secondary action beside the page's title: outlined, never the
  // near-black of a main action; a 44 pt touch target.
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
  },
  dim: { opacity: 0.5 },
  error: { textAlign: "right" },
});
