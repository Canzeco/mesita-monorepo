import { requireOptionalNativeModule } from "expo";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { DEFAULT_PLACE_TZ } from "@/generated/shared/lib/place-time";
import { space } from "@/theme";

import { HeadButton } from "../components/head-button";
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
  timezone = DEFAULT_PLACE_TZ,
  paymentsOn = true,
}: {
  placeId: string;
  kind: ExportKind;
  filter: MonitorFilter;
  /** The file's name, e.g. "bills". */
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
      <HeadButton icon="download" label={busy ? "Exporting…" : "Export"} spoken={busy ? "Exporting" : "Export"} busy={busy} onPress={() => void run()} />
      {error ? (
        <Text role="caption" tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  col: { flexGrow: 1, gap: space.xs },
});
