import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { colors, fontMono, radius, space, weight } from "@/theme";

export type Column<Row> = {
  key: string;
  label: string;
  width: number;
  /** Money and counts: right-aligned, tabular. */
  numeric?: boolean;
  /** The short id: mono, small, muted. */
  mono?: boolean;
  cell: (row: Row) => ReactNode;
};

/** The design system's DataTable (assets/design-system/build.py, MESITA-7518),
 *  the twin of web-business MonitorTable: one white 16pt-corner card that
 *  scrolls sideways under a sticky first column, `separator` hairlines between
 *  44pt rows, 13pt semibold muted headers over 15pt cells, the first column
 *  semibold, money and counts right and tabular, a short id mono 13pt muted,
 *  a row a live re-read just added tinted `tint-soft`. An optional group row
 *  sits over the headers. A string cell is drawn as text. */
export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  groups,
  fresh,
  onRowPress,
}: {
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** Labels over spans of the scrolling columns, in order. */
  groups?: readonly { label: string; span: number }[];
  fresh?: ReadonlySet<string>;
  onRowPress?: (row: Row) => void;
}) {
  const [first, ...rest] = columns;
  if (!first) return null;
  const restWidth = (span: readonly Column<Row>[]) => span.reduce((s, c) => s + c.width, 0);
  const cell = (col: Column<Row>, row: Row, outer: boolean) => {
    const value = col.cell(row);
    return (
      <View key={col.key} style={[styles.cell, { width: col.width }, outer && styles.outer, col.numeric && styles.right]}>
        {typeof value === "string" || typeof value === "number" ? (
          <Text role={col.mono ? "voucherNote" : "small"} numberOfLines={1} tone={col.mono ? "muted" : "ink"} style={[col === first && styles.lead, col.numeric && styles.num, col.mono && styles.mono]}>
            {value}
          </Text>
        ) : (
          value
        )}
      </View>
    );
  };
  const head = (col: Column<Row>, outer: boolean) => (
    <View key={col.key} style={[styles.cell, styles.headCell, { width: col.width }, outer && styles.outer, col.numeric && styles.right]}>
      <Text role="chip" tone="muted" numberOfLines={1}>
        {col.label}
      </Text>
    </View>
  );
  const groupRow = groups ? (
    <View style={styles.row}>
      {groups.map((g, i) => {
        const start = groups.slice(0, i).reduce((s, x) => s + x.span, 0);
        return (
          <View key={g.label} style={[styles.cell, styles.groupCell, { width: restWidth(rest.slice(start, start + g.span)) }]}>
            <Text role="chip" tone="muted" numberOfLines={1}>
              {g.label}
            </Text>
          </View>
        );
      })}
    </View>
  ) : null;
  return (
    <View style={styles.table}>
      <View style={styles.sticky}>
        {groups ? <View style={[styles.cell, styles.groupCell, { width: first.width }]} /> : null}
        <View style={styles.row}>{head(first, true)}</View>
        {rows.map((row) => {
          const key = rowKey(row);
          return (
            <Pressable key={key} accessibilityRole={onRowPress ? "button" : undefined} disabled={!onRowPress} onPress={() => onRowPress?.(row)} style={[styles.row, styles.bodyRow, fresh?.has(key) && styles.fresh]}>
              {cell(first, row, true)}
            </Pressable>
          );
        })}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator persistentScrollbar style={styles.scroller}>
        <View>
          {groupRow}
          <View style={styles.row}>{rest.map((c, i) => head(c, i === rest.length - 1))}</View>
          {rows.map((row) => {
            const key = rowKey(row);
            return (
              <Pressable key={key} accessible={false} disabled={!onRowPress} onPress={() => onRowPress?.(row)} style={[styles.row, styles.bodyRow, fresh?.has(key) && styles.fresh]}>
                {rest.map((c, i) => cell(c, row, i === rest.length - 1))}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

// The system's tokens, read from the guest palette on both sides: paper,
// `separator` hairlines and the `tint-soft` fresh row (MESITA-7518).
const styles = StyleSheet.create({
  table: { flexDirection: "row", backgroundColor: colors.paper, borderRadius: radius.lg, overflow: "hidden" },
  sticky: { borderRightWidth: 1, borderRightColor: colors.hairline, backgroundColor: colors.paper, zIndex: 1 },
  scroller: { flex: 1 },
  row: { flexDirection: "row" },
  bodyRow: { height: 44, borderTopWidth: 1, borderTopColor: colors.hairline },
  cell: { paddingHorizontal: space.md, justifyContent: "center" },
  outer: { paddingHorizontal: space.lg },
  headCell: { height: 36 },
  groupCell: { height: 28, borderBottomWidth: 1, borderBottomColor: colors.hairline },
  right: { alignItems: "flex-end" },
  lead: { fontWeight: weight.semibold },
  num: { fontVariant: ["tabular-nums"] },
  mono: { fontFamily: fontMono },
  fresh: { backgroundColor: colors.freshRow },
});
