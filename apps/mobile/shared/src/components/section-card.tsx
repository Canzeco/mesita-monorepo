import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { usePalette } from "@/components/palette";
import { Text } from "@/components/text";
import { radius, space } from "@/theme";

/** The system's SectionCard (assets/design-system/build.py, MESITA-7517): a
 *  22pt-corner white card on the grey page, no border; a 40pt `tint-soft`
 *  icon chip (12pt corner, 20pt icon), a 17pt semibold title, a 13pt muted
 *  subtitle, a right slot (one small button or one switch), then the body.
 *  20pt padding, 16pt between head and body. On a white page, pass
 *  `onWhite` for the hairline. */
export function SectionCard({
  icon,
  title,
  subtitle,
  right,
  onWhite = false,
  children,
}: {
  icon?: IconName;
  title: string;
  subtitle?: string;
  right?: ReactNode;
  onWhite?: boolean;
  children?: ReactNode;
}) {
  const palette = usePalette();
  return (
    <View style={[styles.card, { backgroundColor: palette.paper }, onWhite && { borderWidth: 1, borderColor: palette.hairline }]}>
      <View style={styles.head}>
        {icon ? (
          <View style={[styles.chip, { backgroundColor: palette.cardChip }]}>
            <Icon name={icon} size={20} strokeWidth={2.25} color={palette.cardChipInk} />
          </View>
        ) : null}
        <View style={styles.words}>
          <Text role="cardTitle" accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? (
            <Text role="note" tone="muted">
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
  card: { borderRadius: radius["2xl"], padding: space.card, gap: space.lg },
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  chip: { width: 40, height: 40, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  words: { flex: 1, minWidth: 0 },
  body: { gap: space.md },
});
