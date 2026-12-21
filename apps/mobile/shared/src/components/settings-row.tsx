import { Children, Fragment, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, radius, space, text } from "@/theme";

// THE SYSTEM'S SettingsGroup (assets/design-system/build.py, MESITA-7516):
// rows in one white inset group with a 16pt corner, an uppercase 13pt muted
// header over it and an optional footnote under it. No border and no shadow on
// the grey page: the white is the card. On a white page it wears a hairline.
const CHIP = 30;
/** Hairlines start at the label, not the icon: chip + gap. */
const LABEL_INSET = CHIP + space.md;

/** A labelled group of rows. `onPaper` for a group on a white page (a
 *  hairline ring), `inset` when it holds a form rather than rows. */
export function SettingsGroup({
  title,
  footnote,
  onPaper = false,
  inset = false,
  children,
}: {
  title?: string;
  footnote?: string;
  onPaper?: boolean;
  inset?: boolean;
  children: ReactNode;
}) {
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <View>
      {title ? <Text role="payKicker" tone="muted" style={styles.header}>{title}</Text> : null}
      <View style={[styles.group, onPaper && styles.ring, inset && styles.inset]}>
        {rows.map((row, i) => (
          <Fragment key={i}>
            {i > 0 ? <View style={styles.divider} /> : null}
            {row}
          </Fragment>
        ))}
      </View>
      {footnote ? <Text role="note" tone="muted" style={styles.footnote}>{footnote}</Text> : null}
    </View>
  );
}

/** One Settings row: icon square, label, optional line under it, optional
 *  value, a chevron when it opens something here, an outbound arrow when it
 *  leaves the app (MESITA-3793: never a chevron for that). */
export function SettingsRow({
  icon,
  mark,
  bare = false,
  dark = false,
  label,
  sub,
  value,
  badge,
  external,
  onPress,
}: {
  /** Left out only where `mark` is given. */
  icon?: IconName;
  /** A brand mark in the square instead of `icon` (Share's channel rows):
   *  only the mark carries colour, so its square is grey, not tinted. */
  mark?: ReactNode;
  /** The mark is a whole app icon: no square behind it. */
  bare?: boolean;
  /** A row about Mesita itself or money: the ink square. */
  dark?: boolean;
  label: string;
  sub?: string;
  /** A muted value before the chevron. */
  value?: string;
  badge?: string;
  /** This row opens a URL outside the app: trailing arrow, not a chevron. */
  external?: boolean;
  onPress?: () => void;
}) {
  const body = (
    <>
      <View style={[styles.chip, mark ? styles.markChip : dark ? styles.darkChip : null, bare && styles.bare]}>
        {mark ?? (icon ? <Icon strokeWidth={2.25} name={icon} size={18} color={dark ? colors.onInk : colors.onRowSquare} /> : null)}
      </View>
      <View style={styles.copy}>
        <View style={styles.title}>
          <Text role="body" style={text.lg}>{label}</Text>
          {badge ? <Text role="meta" tone="muted" style={styles.badge}>{badge}</Text> : null}
        </View>
        {sub ? <Text role="note" tone="muted" numberOfLines={1}>{sub}</Text> : null}
      </View>
      {value ? <Text role="body" tone="muted" style={text.lg} numberOfLines={1}>{value}</Text> : null}
      {onPress ? (
        <Icon strokeWidth={2.5} name={external ? "arrow-up-right" : "chevron-right"} size={16} color={colors.rowEnd} />
      ) : null}
    </>
  );
  if (!onPress) return <View style={styles.row}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { marginHorizontal: space.lg, marginBottom: space.sm },
  footnote: { marginHorizontal: space.lg, marginTop: space.sm },
  group: { backgroundColor: colors.paper, borderRadius: radius.lg, overflow: "hidden", paddingHorizontal: space.lg },
  ring: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  inset: { paddingVertical: space.lg },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.hairline, marginLeft: LABEL_INSET, marginRight: -space.lg },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 44, marginHorizontal: -space.lg, paddingHorizontal: space.lg },
  pressed: { backgroundColor: colors.fill },
  chip: { width: CHIP, height: CHIP, borderRadius: radius.sm, backgroundColor: colors.rowSquare, alignItems: "center", justifyContent: "center" },
  markChip: { backgroundColor: colors.fill },
  darkChip: { backgroundColor: colors.ink },
  bare: { backgroundColor: "transparent", width: undefined, height: undefined, minWidth: CHIP },
  copy: { flex: 1, minWidth: 0, paddingVertical: 11 },
  title: { flexDirection: "row", alignItems: "center", gap: space.xs },
  badge: { backgroundColor: colors.fill, borderRadius: radius.panel, paddingHorizontal: space.xs },
});
