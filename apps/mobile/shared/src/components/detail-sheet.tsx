import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { useKeyboardHeight } from "@/components/use-keyboard-height";
import { businessColors as colors, fontMono, pressedStyle, radius, shadow, space, type } from "@/theme";
import { useT } from "@/lib/i18n/useT";

export type DetailLine = { label: string; value: string; strong?: boolean; muted?: boolean; rule?: boolean };
export type DetailAction = { label: string; icon?: IconName; onPress: () => void };

/** A Monitor row opened (web-business RowModal, a bottom sheet on phones):
 *  the face, title, badge and ✕; a sub line; the big figure (struck when it
 *  did not happen); label/value lines; action buttons; the id. It wears the
 *  system's overlay parts (MESITA-7524): `dim` behind, a 22 pt top corner,
 *  `shadow-float`, and the Window's close mark, a 30 pt grey circle. */
export function DetailSheet({
  open,
  onClose,
  face,
  title,
  badge,
  sub,
  figure,
  struck = false,
  lines = [],
  actions = [],
  id,
  children,
}: {
  open: boolean;
  onClose: () => void;
  face?: ReactNode;
  title: string;
  badge?: ReactNode;
  sub?: string;
  figure?: string;
  struck?: boolean;
  lines?: readonly DetailLine[];
  actions?: readonly DetailAction[];
  id?: string;
  children?: ReactNode;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  // A field inside (Report guest, MESITA-7148) stays above the keyboard.
  const keyboard = useKeyboardHeight();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.page, { paddingBottom: keyboard }]}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: (keyboard ? 0 : insets.bottom) + space.lg }]} accessibilityViewIsModal accessibilityLabel={title}>
          <View style={styles.head}>
            {face}
            <View style={styles.titleCol}>
              <View style={styles.titleRow}>
                <Text role="strong" numberOfLines={1} style={styles.title}>
                  {title}
                </Text>
                {badge}
              </View>
              {sub ? (
                <Text role="small" tone="muted" numberOfLines={2}>
                  {sub}
                </Text>
              ) : null}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={t("app.label.close")} onPress={onClose} style={styles.close}>
              <View style={styles.closeMark}>
                <Icon name="x" size={16} strokeWidth={2.5} color={colors.muted} />
              </View>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {figure ? (
              <Text style={[styles.figure, struck && styles.struck]} tone={struck ? "muted" : "ink"}>
                {figure}
              </Text>
            ) : null}
            {lines.length ? (
              <View>
                {lines.map((line) => (
                  <View key={line.label} style={[styles.line, line.rule && styles.rule]}>
                    <Text role={line.strong ? "label" : "small"} tone={line.strong ? "ink" : "muted"}>
                      {line.label}
                    </Text>
                    <Text role={line.strong ? "label" : "small"} tone={line.muted ? "muted" : "ink"} style={styles.value}>
                      {line.value}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
            {children}
            {actions.length ? (
              <View style={styles.actions}>
                {actions.map((a) => (
                  <Pressable
                    key={a.label}
                    accessibilityRole="button"
                    onPress={a.onPress}
                    style={({ pressed }) => [styles.action, pressed && pressedStyle]}
                  >
                    {a.icon ? <Icon name={a.icon} size={16} /> : null}
                    <Text role="label">{a.label}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            {id ? (
              <Text role="caption" tone="muted" selectable style={styles.id}>
                {id}
              </Text>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.menuScrim },
  sheet: { maxHeight: "88%", backgroundColor: colors.paper, borderTopLeftRadius: radius["2xl"], borderTopRightRadius: radius["2xl"], paddingTop: space.lg, boxShadow: shadow.float },
  head: { flexDirection: "row", alignItems: "flex-start", gap: space.md, paddingHorizontal: 20 },
  titleCol: { flex: 1, minWidth: 0, gap: 2, paddingTop: 2 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  title: { flexShrink: 1 },
  close: { width: 44, height: 44, marginTop: -10, marginRight: -10, alignItems: "center", justifyContent: "center" },
  closeMark: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
  body: { paddingHorizontal: 20, paddingTop: space.lg, gap: space.lg },
  figure: { ...type.cover, fontVariant: ["tabular-nums"] },
  struck: { textDecorationLine: "line-through" },
  line: { flexDirection: "row", justifyContent: "space-between", gap: space.md, paddingVertical: 6 },
  rule: { borderTopWidth: 1, borderTopColor: colors.hairline, marginTop: 4, paddingTop: 10 },
  value: { flexShrink: 1, textAlign: "right", fontVariant: ["tabular-nums"] },
  actions: { gap: space.sm },
  action: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, borderRadius: radius.xl, backgroundColor: colors.fill },
  id: { fontFamily: fontMono, textAlign: "right" },
});
