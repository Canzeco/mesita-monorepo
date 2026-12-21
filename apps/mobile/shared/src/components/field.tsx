import { useState } from "react";
import { StyleSheet, TextInput, View, type TextInputProps } from "react-native";

import { usePalette } from "@/components/palette";
import { Text } from "@/components/text";
import { colors, maxFontSizeMultiplier, radius, space, text, weight } from "@/theme";

// THE SYSTEM'S FIELD (assets/design-system/build.py `Field`, MESITA-7508):
// a 13px semibold muted label over a 48px white box with a 1px `border` edge
// and a 12px corner; 17px text, a `faint` placeholder (the palette's
// `inkRing`); focus turns the edge `tint-text` (the palette's `tabActive`),
// 2px; an error turns it `danger` and adds one 13px `danger` line.

/** `prefix`: a fixed mark inside the field before what is typed, as the
 *  web's Instagram "@" (MESITA-5301). */
type Props = TextInputProps & { label: string; error?: string | null; prefix?: string };

export function Field({ label, error, prefix, onFocus, onBlur, ...input }: Props) {
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const edge = error ? palette.danger : focused ? palette.tabActive : palette.border;
  const ground = [{ borderColor: edge }, focused && styles.focused];
  const events = {
    onFocus: (e: Parameters<NonNullable<TextInputProps["onFocus"]>>[0]) => {
      setFocused(true);
      onFocus?.(e);
    },
    onBlur: (e: Parameters<NonNullable<TextInputProps["onBlur"]>>[0]) => {
      setFocused(false);
      onBlur?.(e);
    },
  };
  return (
    <View style={styles.field}>
      <FieldLabel>{label}</FieldLabel>
      {prefix ? (
        <View style={[styles.input, styles.row, ground]}>
          <Text role="ticketFact" tone="muted">
            {prefix}
          </Text>
          <TextInput
            accessibilityLabel={label}
            placeholderTextColor={palette.inkRing}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            {...input}
            {...events}
            style={[styles.bare, { color: palette.ink }]}
          />
        </View>
      ) : (
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={palette.inkRing}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          {...input}
          {...events}
          style={[styles.input, { color: palette.ink }, ground]}
        />
      )}
      {error ? <FieldError>{error}</FieldError> : null}
    </View>
  );
}

/** The system's field label: 13px semibold, muted. */
export function FieldLabel({ children }: { children: string }) {
  return (
    <Text role="note" tone="muted" style={styles.label}>
      {children}
    </Text>
  );
}

/** The one line under a field that did not take: 13px, danger. */
export function FieldError({ children }: { children: string }) {
  return (
    <Text role="note" tone="danger" accessibilityLiveRegion="polite">
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontWeight: weight.semibold },
  // letterSpacing 0: a reused native text field keeps the last field's spacing
  // (the sign-in code's 9) unless this one sets its own (MESITA-6335).
  input: {
    ...text.lg,
    fontWeight: weight.normal,
    lineHeight: undefined,
    letterSpacing: 0,
    minHeight: 48,
    paddingHorizontal: space.lg,
    backgroundColor: colors.paper,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  // The 2px focus edge keeps the text still: one pixel comes off the inset.
  focused: { borderWidth: 2, paddingHorizontal: space.lg - 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 2 },
  bare: { ...text.lg, fontWeight: weight.normal, lineHeight: undefined, letterSpacing: 0, flex: 1, minHeight: 46 },
});
