import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Icon } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { COUNTRIES, countryOf, type CountryCode } from "@/features/auth";
import { businessColors as colors, disabledOpacity, maxFontSizeMultiplier, pressedStyle, radius, space } from "@/theme";

// The app's one phone field (web components/ui/manage.tsx PhoneField,
// MESITA-7567): a flag and its dial code in the box's left end, a picker of
// every country behind it, and the local number beside it, so no one types a
// country code. Used by Links (WhatsApp, Phone) and Reservations' booking
// phone (MESITA-7585).

/** The flag emoji of a two-letter country code, read off the code itself
 *  (two regional indicator letters), so no list of flags is kept. */
export function flagOf(code: string): string {
  return String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

/** Split "+52 81 8378 2164" into the country whose dial code leads it and
 *  the rest; Mexico when nothing matches. */
function splitPhone(full: string): { code: CountryCode; local: string } {
  const digits = full.replace(/\D/g, "");
  if (!full.trim().startsWith("+") && !digits) return { code: "MX", local: "" };
  const match = [...COUNTRIES].sort((a, b) => b[2].length - a[2].length).find((c) => digits.startsWith(c[2]));
  return match ? { code: match[0], local: digits.slice(match[2].length) } : { code: "MX", local: digits };
}

/** A phone with its country code: the value is "+<dial><digits>", or "" when
 *  empty. The picked country stays while the number's dial code is still
 *  its own (the United States and Canada share +1). */
export function PhoneField({
  value,
  onChange,
  label,
  disabled = false,
  autoFocus = false,
}: {
  value: string;
  onChange: (full: string) => void;
  label: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const start = splitPhone(value);
  const [picked, setPicked] = useState<CountryCode>(start.code);
  const [open, setOpen] = useState(false);
  const code = value.replace(/\D/g, "").startsWith(countryOf(picked).dial) || !value ? picked : start.code;
  const country = countryOf(code);
  const local = value ? value.replace(/\D/g, "").slice(country.dial.length) : "";
  const emit = (c: CountryCode, l: string) => onChange(l.replace(/\D/g, "") ? `+${countryOf(c).dial}${l.replace(/\D/g, "")}` : "");
  return (
    <>
      <View style={[styles.box, disabled && styles.off]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Country dial code: ${country.name}, +${country.dial}`}
          disabled={disabled}
          onPress={() => setOpen(true)}
          style={({ pressed }) => [styles.country, pressed && pressedStyle]}
        >
          <Text role="body">
            {flagOf(code)}
          </Text>
          <Text role="small" style={styles.dial}>
            {`+${country.dial}`}
          </Text>
          <Icon name="chevron-down" size={12} color={colors.muted} />
        </Pressable>
        <TextInput
          accessibilityLabel={label}
          value={local}
          onChangeText={(l) => emit(code, l)}
          editable={!disabled}
          autoFocus={autoFocus}
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          placeholder="55 1234 5678"
          placeholderTextColor={colors.muted}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          style={styles.input}
        />
      </View>
      <Sheet open={open} onClose={() => setOpen(false)}>
        <Text role="title">Country</Text>
        <ScrollView style={styles.list}>
          {COUNTRIES.map(([value, name, dial]) => {
            const chosen = value === code;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityState={{ checked: chosen }}
                onPress={() => {
                  setPicked(value);
                  emit(value, local);
                  setOpen(false);
                }}
                style={({ pressed }) => [styles.row, pressed && pressedStyle]}
              >
                <Text role="body">
                  {flagOf(value)}
                </Text>
                <Text role="body" style={styles.name} numberOfLines={1}>
                  {name}
                </Text>
                <Text role="small" tone="muted" style={styles.dial}>
                  {`+${dial}`}
                </Text>
                {chosen ? <Icon name="check" size={16} color={colors.ink} /> : <View style={styles.tick} />}
              </Pressable>
            );
          })}
        </ScrollView>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: "row", alignItems: "stretch", height: 44, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.fillSoft, overflow: "hidden" },
  country: { flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: space.md, paddingRight: 10, borderRightWidth: 1, borderRightColor: colors.border },
  dial: { fontWeight: "600", fontVariant: ["tabular-nums"] },
  input: { flex: 1, paddingHorizontal: space.md, color: colors.ink, fontVariant: ["tabular-nums"] },
  off: { opacity: disabledOpacity },
  list: { maxHeight: 420, marginTop: space.md },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 48, borderBottomWidth: 1, borderBottomColor: colors.hairline },
  name: { flex: 1, minWidth: 0 },
  tick: { width: 16 },
});
