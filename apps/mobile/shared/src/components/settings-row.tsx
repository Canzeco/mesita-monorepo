import { Children, Fragment, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, pressedStyle, radius, space } from "@/theme";

/** A labelled group, the web Settings panel: a white box, bordered (not
 *  shadowed, the deleted web guest app's PANEL_CLASS), its heading inside, rows split by a
 *  hairline (the deleted web guest app's RowDivider). */
export function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) {
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <View style={styles.group}>
      {title ? <Text role="strong">{title}</Text> : null}
      {rows.map((row, i) => (
        <Fragment key={i}>
          {i > 0 ? <View style={styles.divider} /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

/** One Settings row: icon chip, label, optional line under it, a chevron
 *  when it opens something here, an outbound arrow when it leaves the app
 *  (the deleted web guest app's SettingsLinkRow, MESITA-3793: never a chevron for that). */
export function SettingsRow({
  icon,
  mark,
  bare = false,
  label,
  sub,
  badge,
  external,
  onPress,
}: {
  /** Left out only where `mark` is given. */
  icon?: IconName;
  /** A brand mark in the chip instead of `icon` (Share's channel rows,
   *  the deleted web guest app's CHANNEL_MARKS): only the mark carries colour. */
  mark?: ReactNode;
  /** The mark is a whole app icon: no grey chip behind it. */
  bare?: boolean;
  label: string;
  sub?: string;
  badge?: string;
  /** This row opens a URL outside the app: trailing arrow, not a chevron. */
  external?: boolean;
  onPress?: () => void;
}) {
  const body = (
    <>
      <View style={[styles.chip, bare && styles.bare]}>
        {mark ?? (icon ? <Icon strokeWidth={2.25} name={icon} size={18} /> : null)}
      </View>
      <View style={styles.copy}>
        <View style={styles.title}>
          <Text role="label">{label}</Text>
          {badge ? <Text role="meta" tone="muted" style={styles.badge}>{badge}</Text> : null}
        </View>
        {sub ? <Text role="caption" tone="muted" numberOfLines={1}>{sub}</Text> : null}
      </View>
      {onPress ? (
        <Icon strokeWidth={2.25} name={external ? "arrow-up-right" : "chevron-right"} size={16} color={colors.muted} />
      ) : null}
    </>
  );
  if (!onPress) return <View style={styles.row}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.row, pressed && pressedStyle]}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  group: { backgroundColor: colors.paper, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.sm },
  divider: { height: 1, backgroundColor: colors.border, opacity: 0.6, marginHorizontal: -space.lg },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 44 },
  chip: { width: 36, height: 36, borderRadius: radius.xl, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  bare: { backgroundColor: "transparent" },
  copy: { flex: 1, gap: 2 },
  title: { flexDirection: "row", alignItems: "center", gap: space.xs },
  badge: { backgroundColor: colors.fill, borderRadius: radius.panel, paddingHorizontal: space.xs },
});
