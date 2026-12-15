import * as Clipboard from "expo-clipboard";
import { useEffect, useState, type ReactNode } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { businessColors as colors, radius, space } from "@/theme";

/** A read-only field (web-business ui/manage ReadField): the label, an
 *  "auto" lock when Mesita fills it, and the value, boxed or plain, with a
 *  trailing slot (Open, Copy). */
export function ReadField({
  label,
  icon,
  auto = false,
  boxed = true,
  labelRight,
  trailing,
  children,
}: {
  label: string;
  icon?: IconName;
  auto?: boolean;
  boxed?: boolean;
  labelRight?: ReactNode;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <View style={styles.labelRow}>
          {icon ? <Icon name={icon} size={14} color={colors.muted} /> : null}
          <Text role={boxed ? "label" : "tag"} tone={boxed ? "ink" : "muted"} style={!boxed && styles.eyebrow}>
            {label}
          </Text>
          {auto ? (
            <View style={styles.auto} accessibilityLabel="filled by Mesita">
              <Icon name="lock" size={12} color={colors.muted} />
              <Text role="caption" tone="muted">
                auto
              </Text>
            </View>
          ) : null}
        </View>
        {labelRight}
      </View>
      <View style={styles.valueRow}>
        <View style={[styles.value, boxed && styles.boxed]}>{typeof children === "string" ? <Text role="small">{children}</Text> : children}</View>
        {trailing}
      </View>
    </View>
  );
}

/** "Open ↗": a web address, a phone, a mail; a bare host gets https://. */
export function OpenLink({ href, label = "Open" }: { href: string; label?: string }) {
  const url = /^(https?:|tel:|mailto:|sms:)/i.test(href) ? href : `https://${href}`;
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={`${label} ${href}`} hitSlop={8} onPress={() => void Linking.openURL(url).catch(() => undefined)} style={styles.inline}>
      <Text role="tag" tone="muted">
        {label}
      </Text>
      <Icon name="external-link" size={12} color={colors.muted} />
    </Pressable>
  );
}

/** Copy an id; "Copied" for 1.2 s. A refused clipboard says nothing. */
export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1200);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={copied ? "Copied" : `${label} ${value}`}
      hitSlop={8}
      onPress={() => void Clipboard.setStringAsync(value).then(() => setCopied(true), () => undefined)}
      style={styles.inline}
    >
      <Icon name={copied ? "check" : "copy"} size={14} color={copied ? colors.statusGreenInk : colors.muted} />
      <Text role="tag" tone="muted">
        {copied ? "Copied" : label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6, minWidth: 0 },
  head: { minHeight: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  labelRow: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  eyebrow: { textTransform: "uppercase", letterSpacing: 1.2 },
  auto: { flexDirection: "row", alignItems: "center", gap: 2 },
  valueRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  value: { flex: 1, minWidth: 0, minHeight: 36, justifyContent: "center" },
  boxed: { minHeight: 40, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.fillSoft, paddingHorizontal: 14 },
  inline: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 32 },
});
