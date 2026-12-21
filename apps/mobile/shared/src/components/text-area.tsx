import type { ReactNode } from "react";
import { StyleSheet, TextInput, View } from "react-native";

import { Text } from "@/components/text";
import { businessColors as colors, disabledOpacity, maxFontSizeMultiplier, radius, space, text, weight } from "@/theme";

/** A multi-line field (web-business ui/manage TextArea): the label, its
 *  right slot, and "len / max" when `max` is given; typing stops at max.
 *  It wears the system's Field (MESITA-7508): 13px semibold muted label,
 *  white box, 1px `border` edge, 12px corner, 17px text, `faint` placeholder. */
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
        <Text role="note" tone="muted" style={styles.label}>
          {label}
        </Text>
        <View style={styles.right}>
          {labelRight}
          {max !== undefined ? (
            <Text role="note" tone="muted" style={styles.count}>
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
        placeholderTextColor={colors.inkRing}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={[styles.field, { minHeight: rows * text.lg.lineHeight + 24 }, disabled && styles.off]}
        textAlignVertical="top"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  label: { fontWeight: weight.semibold, flexShrink: 1 },
  right: { flexDirection: "row", alignItems: "center", gap: space.md },
  count: { fontVariant: ["tabular-nums"] },
  field: {
    ...text.lg,
    fontWeight: weight.normal,
    color: colors.ink,
    letterSpacing: 0,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  off: { opacity: disabledOpacity },
});
