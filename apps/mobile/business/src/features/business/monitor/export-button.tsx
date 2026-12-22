import { requireOptionalNativeModule } from "expo";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { usePalette } from "@/components/palette";
import { Text } from "@/components/text";
import { radius, space } from "@/theme";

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
  paymentsOn = true,
}: {
  placeId: string;
  kind: ExportKind;
  filter: MonitorFilter;
  /** The file's name, e.g. "visits". */
  name: string;
  /** The place's timezone, for a list whose read answers none (Views). */
  timezone?: string;
  /** Customers only (MESITA-7700): off, the file has no money columns. */
  paymentsOn?: boolean;
}) {
  return <ExportFile name={name} build={() => exportCsv(placeId, kind, filter, timezone, paymentsOn)} />;
}

/** The button itself: `build` reads the rows and answers the file's text. */
export function ExportFile({ name, build }: { name: string; build: () => Promise<string> }) {
  const palette = usePalette();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!CAN_SHARE) return null;

  async function run() {
    setBusy(true);
    setError(null);
    try {
      await shareCsv(await build(), exportFileName(name));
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
        style={({ pressed }) => [styles.button, { borderColor: palette.border, backgroundColor: palette.paper }, (pressed || busy) && styles.dim]}
      >
        <Icon name="download" size={16} color={palette.ink} />
        <Text role="label">{busy ? "Exporting…" : "Export"}</Text>
      </Pressable>
      {error ? (
        <Text role="caption" tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  col: { alignItems: "flex-start", gap: space.xs },
  // A secondary action in the row under the page's title (MESITA-6551, the
  // web at phone width): outlined, white on the wine band, 44 pt tall.
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 44,
    paddingHorizontal: 20,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  dim: { opacity: 0.5 },
});
