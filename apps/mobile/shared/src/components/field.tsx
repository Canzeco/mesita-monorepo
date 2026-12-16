import { StyleSheet, TextInput, View, type TextInputProps } from "react-native";

import { usePalette } from "@/components/palette";
import { Text } from "@/components/text";
import { colors, maxFontSizeMultiplier, radius, space, type } from "@/theme";

/** `prefix`: a fixed mark inside the field before what is typed, as the
 *  web's Instagram "@" (MESITA-5301). */
type Props = TextInputProps & { label: string; error?: string | null; prefix?: string };

export function Field({ label, error, prefix, ...input }: Props) {
  const palette = usePalette();
  const ground = { color: palette.ink, borderColor: error ? palette.danger : palette.border };
  return (
    <View style={styles.field}>
      <Text role="tag" tone="muted">
        {label}
      </Text>
      {prefix ? (
        <View style={[styles.input, styles.row, ground]}>
          <Text tone="muted">{prefix}</Text>
          <TextInput
            accessibilityLabel={label}
            placeholderTextColor={palette.muted}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            {...input}
            style={[styles.bare, { color: palette.ink }]}
          />
        </View>
      ) : (
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={palette.muted}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          {...input}
          style={[styles.input, ground]}
        />
      )}
      {error ? <FieldError>{error}</FieldError> : null}
    </View>
  );
}

export function FieldError({ children }: { children: string }) {
  return (
    <Text role="caption" tone="danger" accessibilityLiveRegion="polite">
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  field: { gap: space.xs },
  // letterSpacing 0: a reused native text field keeps the last field's spacing
  // (the sign-in code's 9) unless this one sets its own (MESITA-6335).
  input: {
    ...type.small, lineHeight: undefined,
    letterSpacing: 0,
    minHeight: 44,
    paddingHorizontal: space.md,
    backgroundColor: colors.paper,
    borderWidth: 1,
    borderRadius: radius.xl,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 2 },
  bare: { ...type.small, lineHeight: undefined, letterSpacing: 0, flex: 1, minHeight: 44 },
});
