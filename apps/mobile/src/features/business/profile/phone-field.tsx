import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";

import { COUNTRIES, CountryChip, type CountryCode } from "@/features/auth";
import { businessColors as colors, maxFontSizeMultiplier, radius, space } from "@/theme";

/** Split "+52 81 8378 2164" into the country whose dial code leads it and
 *  the rest; Mexico when nothing matches. */
function splitPhone(full: string): { code: CountryCode; local: string } {
  const digits = full.replace(/\D/g, "");
  if (!full.trim().startsWith("+") && !digits) return { code: "MX", local: "" };
  const match = [...COUNTRIES].sort((a, b) => b[2].length - a[2].length).find((c) => digits.startsWith(c[2]));
  return match ? { code: match[0], local: digits.slice(match[2].length) } : { code: "MX", local: digits };
}

/** A phone with its country code (web PhoneField): the dial chip and the
 *  local number; the value is "+<dial><digits>", or "" when empty. */
export function PhoneField({ value, onChange, label, disabled = false }: { value: string; onChange: (full: string) => void; label: string; disabled?: boolean }) {
  const start = splitPhone(value);
  const [code, setCode] = useState<CountryCode>(start.code);
  const local = splitPhone(value).local;
  const dial = (c: CountryCode) => COUNTRIES.find((x) => x[0] === c)?.[2] ?? "52";
  const emit = (c: CountryCode, l: string) => onChange(l.replace(/\D/g, "") ? `+${dial(c)}${l.replace(/\D/g, "")}` : "");
  return (
    <View style={[styles.row, disabled && styles.off]}>
      <CountryChip
        code={code}
        onChange={(c) => {
          setCode(c);
          emit(c, local);
        }}
      />
      <TextInput
        accessibilityLabel={label}
        value={local}
        onChangeText={(l) => emit(code, l)}
        editable={!disabled}
        keyboardType="phone-pad"
        textContentType="telephoneNumber"
        placeholder="81 8378 2164"
        placeholderTextColor={colors.muted}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={styles.input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.sm },
  input: { flex: 1, height: 44, paddingHorizontal: space.md, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.fillSoft, color: colors.ink, fontVariant: ["tabular-nums"] },
  off: { opacity: 0.5 },
});
