import { StyleSheet } from "react-native";

import { Text } from "@/components/text";
import { features } from "@/lib/app-features";
import { useT } from "@/lib/i18n/useT";
import { space } from "@/theme";

/** Mesita Mini's one mention of Mesita: no link, no store, no full app.
 *  Mesita itself draws the same screens and says nothing here. */
export function PoweredBy() {
  const t = useT();
  if (features.discovery) return null;
  return <Text role="caption" tone="muted" style={styles.line}>{t("pay.mini.poweredBy")}</Text>;
}

const styles = StyleSheet.create({ line: { textAlign: "center", paddingVertical: space.sm } });
