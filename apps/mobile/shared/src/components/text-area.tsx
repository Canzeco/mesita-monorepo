import type { ReactNode } from "react";
import { StyleSheet, TextInput, View } from "react-native";

import { Text } from "@/components/text";
import { businessColors as colors, maxFontSizeMultiplier, radius, space, type } from "@/theme";

/** A multi-line field (web-business ui/manage TextArea): the label, its
 *  right slot, and "len / max" when `max` is given; typing stops at max. */
export function TextArea({
  label,
  value,
  onChange,
  max,
  rows = 4,
  placeholder,
  disabled = false,
  labelRight,
  bare = false,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  max?: number;
  rows?: number;
  placeholder?: string;
  disabled?: boolean;
  labelRight?: ReactNode;
  /** The row around it already says the label and the count. */
  bare?: boolean;
}) {
  return (
    <View style={styles.wrap}>
      {bare ? null : (
      <View style={styles.head}>
        <Text role="label" style={styles.label}>
          {label}
        </Text>
        <View style={styles.right}>
          {labelRight}
          {max !== undefined ? (
            <Text role="caption" tone="muted" style={styles.count}>
              {`${value.length} / ${max}`}
            </Text>
          ) : null}
        </View>
      </View>
      )}
      <TextInput
        accessibilityLabel={label}
        multiline
        value={value}
        onChangeText={(next) => onChange(max !== undefined ? next.slice(0, max) : next)}
        maxLength={max}
        editable={!disabled}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={[styles.field, { minHeight: rows * type.prose.lineHeight + 20 }, disabled && styles.off]}
        textAlignVertical="top"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  label: { color: colors.ink, flexShrink: 1 },
  right: { flexDirection: "row", alignItems: "center", gap: space.md },
  count: { fontVariant: ["tabular-nums"] },
  field: {
    ...type.prose,
    color: colors.ink,
    letterSpacing: 0,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.fillSoft,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  off: { opacity: 0.5 },
});
