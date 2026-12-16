import { StyleSheet, TextInput, View } from "react-native";

import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, maxFontSizeMultiplier, radius, space, type } from "@/theme";

import { Box } from "./box";

/** WHO THE TABLE IS UNDER: the name, and nothing else. The answer comes in
 *  the app (MESITA-7158), so no phone and no way to be told is asked. */
export function ReserveDetails({ firstName, lastName, onName }: {
  firstName: string;
  lastName: string;
  onName: (next: { firstName?: string; lastName?: string }) => void;
}) {
  const t = useT();
  return (
    <Box title={t("bookings.reserve.underName")}>
      <View style={styles.names}>
        <Field label={t("bookings.reserve.firstName")} value={firstName} onChangeText={(next) => onName({ firstName: next })} />
        <Field label={t("bookings.reserve.lastName")} value={lastName} onChangeText={(next) => onName({ lastName: next })} />
      </View>
    </Box>
  );
}

function Field({ label, value, onChangeText }: { label: string; value: string; onChangeText: (next: string) => void }) {
  return (
    <View style={styles.field}>
      <Text role="label">{label}</Text>
      <TextInput value={value} onChangeText={onChangeText} accessibilityLabel={label} placeholderTextColor={colors.muted} maxFontSizeMultiplier={maxFontSizeMultiplier} style={styles.input} />
    </View>
  );
}

const styles = StyleSheet.create({
  names: { flexDirection: "row", gap: space.sm },
  field: { gap: space.xs, flexGrow: 1, flexBasis: 0, minWidth: 0 },
  input: { ...type.body, lineHeight: undefined, letterSpacing: 0, height: 48, paddingHorizontal: space.md, borderWidth: 1, borderColor: colors.ringRest, borderRadius: radius.lg, color: colors.ink },
});
