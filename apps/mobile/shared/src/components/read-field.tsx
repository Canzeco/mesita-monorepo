import * as Clipboard from "expo-clipboard";
import { useEffect, useState, type ReactNode } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { businessColors as colors, radius, space, weight } from "@/theme";
import { useT } from "@/lib/i18n/useT";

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
  const t = useT();
  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <View style={styles.labelRow}>
          {icon ? <Icon name={icon} size={14} color={colors.muted} /> : null}
          <Text role={boxed ? "note" : "tag"} tone="muted" style={boxed ? styles.label : styles.eyebrow}>
            {label}
          </Text>
          {auto ? (
            <View style={styles.auto} accessibilityLabel={t("app.label.filledByMesita")}>
              <Icon name="lock" size={12} color={colors.muted} />
              <Text role="caption" tone="muted">
                {t("app.label.auto")}
              </Text>
            </View>
          ) : null}
        </View>
        {labelRight}
      </View>
      <View style={styles.valueRow}>
        <View style={[styles.value, boxed && styles.boxed]}>{typeof children === "string" ? <Text role="ticketFact">{children}</Text> : children}</View>
        {trailing}
      </View>
    </View>
  );
}

/** "Open ↗": a web address, a phone, a mail; a bare host gets https://. */
export function OpenLink({ href, label: given }: { href: string; label?: string }) {
  const t = useT();
  const label = given ?? t("app.label.open");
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
export function CopyButton({ value, label: given }: { value: string; label?: string }) {
  const t = useT();
  const label = given ?? t("app.label.copy");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1200);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={copied ? t("app.label.copied") : `${label} ${value}`}
      hitSlop={8}
      onPress={() => void Clipboard.setStringAsync(value).then(() => setCopied(true), () => undefined)}
      style={styles.inline}
    >
      <Icon name={copied ? "check" : "copy"} size={14} color={copied ? colors.statusGreenInk : colors.muted} />
      <Text role="tag" tone="muted">
        {copied ? t("app.label.copied") : label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6, minWidth: 0 },
  head: { minHeight: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  labelRow: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  label: { fontWeight: weight.semibold },
  eyebrow: { textTransform: "uppercase", letterSpacing: 1.2 },
  auto: { flexDirection: "row", alignItems: "center", gap: 2 },
  valueRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  value: { flex: 1, minWidth: 0, minHeight: 36, justifyContent: "center" },
  // The system's Field box (MESITA-7508): 48 tall, 1px `border` edge, 12px
  // corner, 16 inset. It keeps the grey fill: a value you cannot type into.
  boxed: { minHeight: 48, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.fillSoft, paddingHorizontal: space.lg },
  inline: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 32 },
});
