import { StyleSheet, TextInput, View, type TextInputProps } from "react-native";

import { Text } from "@/components/text";
import { colors, maxFontSizeMultiplier, radius, space, type } from "@/theme";

/** `prefix`: a fixed mark inside the field before what is typed, as the
 *  web's Instagram "@" (MESITA-5301). */
type Props = TextInputProps & { label: string; error?: string | null; prefix?: string };

export function Field({ label, error, prefix, ...input }: Props) {
  return (
    <View style={styles.field}>
      <Text role="tag" tone="muted">
        {label}
      </Text>
      {prefix ? (
        <View style={[styles.input, styles.row, error ? styles.wrong : null]}>
          <Text tone="muted">{prefix}</Text>
          <TextInput
            accessibilityLabel={label}
            placeholderTextColor={colors.muted}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            {...input}
            style={styles.bare}
          />
        </View>
      ) : (
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={colors.muted}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          {...input}
          style={[styles.input, error ? styles.wrong : null]}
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
    ...type.small,
    letterSpacing: 0,
    minHeight: 44,
    paddingHorizontal: space.md,
    color: colors.ink,
    backgroundColor: colors.paper,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.xl,
  },
  wrong: { borderColor: colors.danger },
  row: { flexDirection: "row", alignItems: "center", gap: 2 },
  bare: { ...type.small, letterSpacing: 0, flex: 1, minHeight: 44, color: colors.ink },
});
