import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { Platform, Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { businessColors as colors, pressedStyle, radius } from "@/theme";

const toDate = (hhmm: string) => {
  const [h, m] = (hhmm || "09:00").split(":").map(Number);
  const d = new Date();
  d.setHours(Number.isFinite(h) ? h : 9, Number.isFinite(m) ? m : 0, 0, 0);
  return d;
};
const toHHMM = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** A time of day ("09:00"), the web's <input type=time>: the system picker,
 *  inline on iOS, the clock dialog on Android. */
export function TimeField({ value, onChange, label, disabled = false }: { value: string; onChange: (hhmm: string) => void; label: string; disabled?: boolean }) {
  const pick = (e: DateTimePickerEvent, d?: Date) => {
    if (e.type === "set" && d) onChange(toHHMM(d));
  };
  if (Platform.OS === "ios") {
    return (
      <View style={styles.box}>
        <DateTimePicker accessibilityLabel={label} mode="time" display="compact" value={toDate(value)} onChange={pick} disabled={disabled} locale="en-GB" />
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value || "not set"}`}
      disabled={disabled}
      onPress={() => DateTimePickerAndroid.open({ mode: "time", is24Hour: true, value: toDate(value), onChange: pick })}
      style={({ pressed }) => [styles.box, pressed && pressedStyle]}
    >
      <Text role="small" style={styles.num}>
        {value || "--:--"}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, height: 40, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.fillSoft, alignItems: "center", justifyContent: "center" },
  num: { fontVariant: ["tabular-nums"] },
});
