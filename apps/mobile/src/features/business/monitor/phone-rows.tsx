import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { GuestAvatar, StatusBox, type StatusTone } from "@/components/badges";
import { Text } from "@/components/text";
import { colors, fontMono, space } from "@/theme";

import { customerCode, type Face } from "./model";

/** A label-and-value line under a row. */
export type RowLine = {
  label: string;
  value: string;
  numeric?: boolean;
  mono?: boolean;
  /** A money line's ink, as the web's column `ink` (red: credit owed). */
  ink?: "red" | "green";
};

/** One row of a Monitor card, as the web draws it below `lg` (MonitorTable's
 *  PhoneRows, MESITA-6550): the face and name with one grey line under it on
 *  the left; the main amount and its status box on the right; every other
 *  column a label-and-value line under the row, indented to the name. */
export type PhoneRow = {
  key: string;
  face: ReactNode;
  /** The face's width; the lines indent to it plus the gap. */
  faceWidth?: number;
  name: string;
  /** A guest with no key (deleted, signed out) reads quiet. */
  quiet?: boolean;
  sub?: string | null;
  main?: string | null;
  struck?: boolean;
  /** A ticket's status wears its catalog colour; with no tone it is a word. */
  status?: { label: string; tone: StatusTone | null } | null;
  lines?: readonly RowLine[];
};

const FACE = 28;
const GAP = 10;

/** The guest's face, as on every Monitor row: a deleted guest has none. */
export function RowFace({ face, customer, size = FACE }: { face?: Face; customer: string | null; size?: number }) {
  return <GuestAvatar photo={customer ? (face?.avatar_url ?? null) : null} instagram={customer ? (face?.instagram ?? false) : false} size={size} />;
}

/** The grey line: the guest's #code, then what the page adds. */
export function guestLine(customer: string | null, ...rest: (string | null | undefined)[]): string | null {
  return [customer ? customerCode(customer) : null, ...rest].filter((v) => v && v !== "—").join(" · ") || null;
}

/** A Monitor card's rows. A line with nothing to say ("—") is left out; the
 *  sheet has every field. */
export function PhoneRows<R>({
  rows,
  describe,
  fresh,
  onOpen,
}: {
  rows: readonly R[];
  describe: (row: R) => PhoneRow;
  fresh?: (row: R) => boolean;
  onOpen?: (row: R) => void;
}) {
  return (
    <View>
      {rows.map((row, i) => {
        const r = describe(row);
        const lines = (r.lines ?? []).filter((l) => l.value && l.value !== "—");
        const body = (
          <>
            <View style={styles.top}>
              {r.face}
              <View style={styles.words}>
                <Text role="label" tone={r.quiet ? "muted" : "ink"}>
                  {r.name}
                </Text>
                {r.sub ? (
                  <Text role="caption" tone="muted" style={styles.num}>
                    {r.sub}
                  </Text>
                ) : null}
              </View>
              {r.main || r.status ? (
                <View style={styles.right}>
                  {r.main ? (
                    <Text role="label" tone={r.struck ? "muted" : "ink"} style={[styles.num, r.struck && styles.struck]}>
                      {r.main}
                    </Text>
                  ) : null}
                  {r.status ? (
                    r.status.tone ? (
                      <StatusBox status={{ label: r.status.label, tone: r.status.tone }} />
                    ) : (
                      <Text role="caption" tone="muted">
                        {r.status.label}
                      </Text>
                    )
                  ) : null}
                </View>
              ) : null}
            </View>
            {lines.length ? (
              <View style={[styles.lines, { paddingLeft: (r.faceWidth ?? FACE) + GAP }]}>
                {lines.map((l) => (
                  <View key={l.label} style={styles.line}>
                    <Text role="caption" tone="muted">
                      {l.label}
                    </Text>
                    <Text
                      role="caption"
                      tone={l.ink === "red" ? "statusRedInk" : l.ink === "green" ? "statusGreenInk" : undefined}
                      style={[styles.value, l.numeric && styles.num, l.mono && styles.mono]}
                    >
                      {l.value}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </>
        );
        const style = [styles.row, i > 0 && styles.divider, fresh?.(row) && styles.fresh];
        return onOpen ? (
          <Pressable key={r.key} accessibilityRole="button" onPress={() => onOpen(row)} style={({ pressed }) => [...style, pressed && styles.pressed]}>
            {body}
          </Pressable>
        ) : (
          <View key={r.key} style={style}>
            {body}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm, minHeight: 44 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.fillSoft },
  /** A row the place's channel just brought in (MESITA-6360). */
  fresh: { backgroundColor: colors.freshRow },
  top: { flexDirection: "row", alignItems: "flex-start", gap: GAP },
  words: { flex: 1, minWidth: 0 },
  right: { flexShrink: 0, alignItems: "flex-end", gap: space.xs },
  num: { fontVariant: ["tabular-nums"] },
  struck: { textDecorationLine: "line-through" },
  lines: { gap: 2 },
  line: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: space.md },
  value: { flexShrink: 1, textAlign: "right" },
  mono: { fontFamily: fontMono },
});
