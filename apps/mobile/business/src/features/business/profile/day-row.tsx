import { Pressable, StyleSheet, View } from "react-native";

import { Switch } from "@/components/switch";
import { Text } from "@/components/text";
import { space } from "@/theme";

import { FreeRow } from "../components/settings-card";
import { weekdayName, type Day, type DayHours } from "./model";
import { TimeField } from "./time-field";

/** One day: its name and its switch, then an Opens and a Closes per shift. */
export function DayRow({ day, hours: h, disabled, onChange }: { day: Day; hours: DayHours; disabled: boolean; onChange: (patch: Partial<DayHours>) => void }) {
  const name = weekdayName(day, "en");
  const setRange = (i: number, patch: Partial<{ open: string; close: string }>) =>
    i === 0 ? onChange(patch) : onChange({ more: h.more.map((x, j) => (j === i - 1 ? { ...x, ...patch } : x)) });
  return (
    <FreeRow style={styles.day}>
      <View style={styles.dayHead}>
        <Text role="rowStrong" style={styles.flex}>
          {name}
        </Text>
        <Switch
          on={!h.closed}
          pending={disabled}
          label={`${name} open`}
          // Opening a day never shows empty times: 9 to 9 when it kept none.
          onPress={() => onChange(h.closed ? { closed: false, open: h.open || "09:00", close: h.close || "21:00" } : { closed: true })}
        />
      </View>
      {h.closed ? (
        <Text role="small" tone="muted">
          Closed
        </Text>
      ) : (
        [{ open: h.open, close: h.close }, ...h.more].map((r, i) => {
          const shift = i > 0 ? `, shift ${i + 1}` : "";
          return (
            <View key={i} style={styles.times}>
              <TimeField label={`${name} opens${shift}`} value={r.open} disabled={disabled} onChange={(v) => setRange(i, { open: v })} />
              <TimeField label={`${name} closes${shift}`} value={r.close} disabled={disabled} onChange={(v) => setRange(i, { close: v })} />
              {i > 0 ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${name} shift ${i + 1}`} hitSlop={10} disabled={disabled} onPress={() => onChange({ more: h.more.filter((_, j) => j !== i - 1) })}>
                  <Text role="caption" tone="muted" style={styles.bold}>
                    Remove
                  </Text>
                </Pressable>
              ) : null}
            </View>
          );
        })
      )}
    </FreeRow>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  bold: { fontWeight: "600" },
  day: { gap: space.sm, paddingVertical: 14 },
  dayHead: { flexDirection: "row", alignItems: "center", gap: space.md },
  times: { flexDirection: "row", alignItems: "center", gap: space.md },
});
