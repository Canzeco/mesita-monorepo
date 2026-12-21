import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, radius, shadow, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

type Props = { title?: string; label: string; onClose: () => void; children: ReactNode };

/** The system's Window (assets/design-system/build.py, MESITA-7524): a white
 *  card with a 22 pt corner and `shadow-float`, 20 pt in from the edges over
 *  the `dim` screen; a 52 pt bar with the 17 pt semibold title centred and the
 *  close mark, a 30 pt grey circle inside a 44 pt target, on the right. Its
 *  route is a transparent modal. */
export function Window({ title, label, onClose, children }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.page, { paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.lg }]}>
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
      {/* The shadow sits on a frame of its own: a clipping card would clip it. */}
      <View style={styles.frame}>
      <View style={styles.card} accessibilityViewIsModal accessibilityLabel={label}>
        {title ? (
          <View style={styles.header}>
            <View style={styles.side} />
            <Text role="heading" numberOfLines={1} style={styles.title}>
              {title}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t("app.label.close")} onPress={onClose} style={styles.side}>
              <View style={styles.closeMark}>
                <Icon strokeWidth={2.5} name="x" size={16} color={colors.muted} />
              </View>
            </Pressable>
          </View>
        ) : null}
        {children}
      </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: "center", paddingHorizontal: 20, backgroundColor: colors.dim },
  frame: { maxHeight: "100%", borderRadius: radius["2xl"], boxShadow: shadow.float },
  card: { flexShrink: 1, overflow: "hidden", borderRadius: radius["2xl"], backgroundColor: colors.paper },
  header: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderColor: colors.hairline,
  },
  title: { flex: 1, textAlign: "center" },
  side: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  closeMark: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
});
