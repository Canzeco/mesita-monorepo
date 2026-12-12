import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { StatusBox, type TicketStatus } from "@/components/status-box";
import { Text } from "@/components/text";
import { space } from "@/theme";

import { FreeRow } from "../components/settings-card";

/** One row of Payments › Accounts (MESITA-6782, the web's ACCOUNT_ROW at
 *  phone width): its name in grey, what it says, then its status on the left
 *  and its buttons on the right. */
export function AccountRow({ label, status, actions, children }: { label: string; status?: TicketStatus | null; actions?: ReactNode; children?: ReactNode }) {
  return (
    <FreeRow style={styles.row}>
      <Text role="small" tone="muted" accessibilityRole="header">
        {label}
      </Text>
      <View style={styles.words}>{children}</View>
      {status || actions ? (
        <View style={styles.controls}>
          {status ? <StatusBox status={status} /> : <View />}
          <View style={styles.actions}>{actions}</View>
        </View>
      ) : null}
    </FreeRow>
  );
}

const styles = StyleSheet.create({
  row: { gap: 10 },
  words: { gap: space.xs },
  controls: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: space.lg, rowGap: 10 },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: space.sm },
});
