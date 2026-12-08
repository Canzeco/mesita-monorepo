import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { colors, radius, space } from "@/theme";

import { Box } from "../components/box";

// General's one card pattern (web SettingsRows, MESITA-6301): a titled card
// of rows, each a small label, its body and the row's action on the right.

/** One row of a card (web SettingsRow): a small label, its body, and the
 *  row's action on the right. */
export function Row({ label, action, children }: { label: string; action?: ReactNode; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <View style={styles.flex}>
        <Text role="tag" tone="muted">
          {label}
        </Text>
        {children}
      </View>
      {action ? <View style={styles.action}>{action}</View> : null}
    </View>
  );
}

export function Card({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <Box style={styles.card}>
      <View style={styles.cardHead}>
        <Text role="strong" accessibilityRole="header">
          {title}
        </Text>
        {sub ? (
          <Text role="small" tone="muted">
            {sub}
          </Text>
        ) : null}
      </View>
      {children}
    </Box>
  );
}

export function ErrorLine({ text }: { text: string | null }) {
  return text ? (
    <View style={styles.error} accessibilityRole="alert">
      <Text role="small" tone="danger">
        {text}
      </Text>
    </View>
  ) : null;
}

export function Divider() {
  return <View style={styles.divider} />;
}

const styles = StyleSheet.create({
  card: { gap: space.md },
  cardHead: { gap: 2 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  action: { flexShrink: 0 },
  divider: { height: 1, backgroundColor: colors.border, marginHorizontal: -20 },
  error: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.statusRed },
});
