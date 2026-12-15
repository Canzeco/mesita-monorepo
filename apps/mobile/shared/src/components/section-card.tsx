import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { businessColors as colors, radius, space } from "@/theme";

/** A Business box (web-business SectionCard): a 40pt grey icon chip, the
 *  title, a one-line subtitle, a right slot, then the box's body. */
export function SectionCard({
  icon,
  title,
  subtitle,
  right,
  children,
}: {
  icon?: IconName;
  title: string;
  subtitle?: string;
  right?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        {icon ? (
          <View style={styles.chip}>
            <Icon name={icon} size={20} />
          </View>
        ) : null}
        <View style={styles.words}>
          <Text role="strong" accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? (
            <Text role="caption" tone="muted">
              {subtitle}
            </Text>
          ) : null}
        </View>
        {right}
      </View>
      {children ? <View style={styles.body}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, padding: 20, gap: space.lg },
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  chip: { width: 40, height: 40, borderRadius: radius.xl, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  words: { flex: 1, minWidth: 0, gap: 2 },
  body: { gap: space.md },
});
