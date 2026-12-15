import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { colors, radius, space } from "@/theme";

export type TicketEvent = {
  what: string;
  /** Its time in words; none when the server did not say when. */
  when?: string | null;
  /** done: a full dot. next: hollow, still to come. bad: red, what failed. */
  state?: "done" | "next" | "bad";
};

/** WHAT HAPPENED (MESITA-6794): a ticket's events, oldest first. An event
 *  nobody can vouch for is left out, never guessed.
 *
 *    <Happened title={t("tickets.look.happened")} events={[{ what: "You sent it", when: "7:10 PM" }]} />
 */
export function Happened({ title, events }: { title: string; events: readonly TicketEvent[] }) {
  if (events.length === 0) return null;
  return (
    <View style={styles.box}>
      <Text role="payLine" accessibilityRole="header">{title}</Text>
      <View>
      {events.map((event, i) => {
        const state = event.state ?? "done";
        const tone = state === "next" ? "muted" : "ink";
        return (
          <View key={`${event.what}-${i}`} accessible style={styles.row}>
            <View style={[styles.dot, state === "bad" && styles.bad, state === "next" && styles.next]} />
            <Text role="label" tone={tone} style={styles.what}>{event.what}</Text>
            {event.when ? <Text role="small" tone="muted">{event.when}</Text> : null}
          </View>
        );
      })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.sm, backgroundColor: colors.paper, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: 10, gap: space.xs },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 28 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.ink },
  next: { backgroundColor: colors.paper, borderWidth: 2, borderColor: colors.ringRest },
  bad: { backgroundColor: colors.statusRedInk },
  what: { flex: 1 },
});
