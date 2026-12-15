import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { Text } from "@/components/text";
import { businessColors as colors, radius, space } from "@/theme";

// THE CONSOLE'S ONE CARD (MESITA-6782, the web's SettingsRows at phone
// width): a title with at most one grey line and one quiet action at its
// end, then hairline rows. A row's label and its control share the first
// line; its value sits under them across the whole card.

/** The card and its title; `children` draw their own rows or body. */
export function PlainCard({
  title,
  count,
  sub,
  right,
  children,
  style,
}: {
  title: string;
  /** A quiet count after the title. */
  count?: string | null;
  sub?: ReactNode;
  right?: ReactNode;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.card, style]}>
      <View style={styles.head}>
        <View style={styles.titles}>
          <Text role="boxTitle" accessibilityRole="header">
            {title}
            {count ? (
              <Text role="boxTitle" tone="muted" style={styles.num}>
                {`  ${count}`}
              </Text>
            ) : null}
          </Text>
          {typeof sub === "string" ? (
            <Text role="small" tone="muted">
              {sub}
            </Text>
          ) : (
            sub
          )}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

/** One row: label · control, then the value. */
export function SettingsRow({ label, action, children }: { label: ReactNode; action?: ReactNode; children?: ReactNode }) {
  return (
    <View style={styles.row}>
      <View style={styles.line}>
        {typeof label === "string" ? (
          <Text role="small" tone="muted" style={styles.label}>
            {label}
          </Text>
        ) : (
          <View style={styles.label}>{label}</View>
        )}
        {action ? <View style={styles.action}>{action}</View> : null}
      </View>
      {typeof children === "string" ? <Text role="small">{children}</Text> : children ? <View style={styles.value}>{children}</View> : null}
    </View>
  );
}

/** A row that draws its own content (a person, a button, a map's caption). */
export function FreeRow({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.row, style]}>{children}</View>;
}

/** A value Mesita reads from elsewhere and the owner can't edit: whose it is. */
export function FromNote({ whose = "Google" }: { whose?: "Google" | "Mesita" | "Foursquare" }) {
  return (
    <Text role="voucherNote" tone="muted">
      From {whose}
    </Text>
  );
}

/** What a save was refused with, as a card's last row or on its own. */
export function ErrorLine({ text, row = false }: { text: string | null; row?: boolean }) {
  if (!text) return null;
  const box = (
    <View style={styles.error} accessibilityRole="alert">
      <Text role="small" tone="danger">
        {text}
      </Text>
    </View>
  );
  return row ? <FreeRow>{box}</FreeRow> : box;
}

const styles = StyleSheet.create({
  card: { borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, overflow: "hidden" },
  head: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.md, paddingHorizontal: space.lg, paddingTop: 18, paddingBottom: 14 },
  titles: { flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0, gap: space.xs },
  num: { fontVariant: ["tabular-nums"] },
  row: { gap: 6, paddingHorizontal: space.lg, paddingVertical: space.lg, borderTopWidth: 1, borderTopColor: colors.hairline },
  line: { flexDirection: "row", alignItems: "center", gap: space.lg },
  label: { flex: 1, minWidth: 0 },
  action: { flexShrink: 0, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: space.sm },
  value: { gap: 2 },
  error: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.statusRed },
});
