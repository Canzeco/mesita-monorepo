import { StyleSheet } from "react-native";

import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { space } from "@/theme";

/** Mesita Mini's one mention of Mesita: no link, no store, no full app. */
export function PoweredBy() {
  const t = useT();
  return <Text role="caption" tone="muted" style={styles.line}>{t("pay.mini.poweredBy")}</Text>;
}

const styles = StyleSheet.create({ line: { textAlign: "center", paddingVertical: space.sm } });
