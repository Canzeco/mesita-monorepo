import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { ticketProgress } from "@/lib/ticket-progress";
import { colors, radius, space } from "@/theme";

/** A REFUND'S LIFE, before there is one (Pato, MESITA-7234): the four steps of
 *  its progress bar, each with what happens. The last line is the one promise
 *  Mesita does not make (docs/tickets/refund.md). */
export function RefundRoad() {
  const t = useT();
  const steps = ticketProgress("refund", "waiting")?.steps ?? [];
  const lines = [t("tickets.refund.road.pending"), t("tickets.refund.road.processing"), t("tickets.refund.road.sent"), t("tickets.refund.road.completed")];
  return (
    <View style={styles.road}>
      {steps.map((step, i) => (
        <View key={step} style={styles.step}>
          <View style={styles.rail}>
            <View style={styles.mark}><Text role="label">{String(i + 1)}</Text></View>
            {i < steps.length - 1 ? <View style={styles.line} /> : null}
          </View>
          <View style={styles.words}>
            <Text role="strong">{step}</Text>
            <Text role="small" tone="muted">{lines[i]}</Text>
          </View>
        </View>
      ))}
      <Text role="small" tone="muted" style={styles.note}>{t("tickets.refund.road.note")}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  road: { alignSelf: "stretch", marginTop: space.xl },
  step: { flexDirection: "row", gap: space.md },
  rail: { alignItems: "center" },
  mark: { width: 28, height: 28, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
  line: { flex: 1, width: 2, backgroundColor: colors.fill },
  words: { flex: 1, gap: 2, paddingTop: 3, paddingBottom: space.lg },
  note: { textAlign: "center" },
});
