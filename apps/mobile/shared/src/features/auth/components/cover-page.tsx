import { useEffect, useRef, type ComponentRef, type ReactNode } from "react";
import { useT } from "@/lib/i18n/useT";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { CoverWordmark, PhotoCover } from "@/components/photo-cover";
import { Text } from "@/components/text";
import { useKeyboardHeight } from "@/components/use-keyboard-height";
import { DS } from "@/generated/design-system";
import { colors, space } from "@/theme";

import { HEADLINE, VALUE_LINE } from "../model";

type Props = {
  children: ReactNode;
  footer?: string;
  onClose?: () => void;
  /** On a tab: the photo ends above the bar, as the web's does. Android's bar
   *  already takes its own room. */
  aboveBar?: boolean;
  /** The headline and its line when a link says more (a gift, a Pay QR). */
  headline?: string;
  line?: string;
};

/** The sign-in photo: the wordmark, the headline, the line, then the form. */
export function CoverPage({ children, footer, onClose, aboveBar = false, headline, line }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  // The Sign tab sits above the bar as a sibling, not an overlay: the tab
  // bar already reserves its own bottom inset, so this screen adds none —
  // doing so doubled the gap between the photo and the bar (MESITA-6295
  // follow-up). A raised keyboard still needs clearing, so the button stays
  // visible above it.
  const above = keyboard > 0 ? keyboard + (Platform.OS === "android" ? insets.bottom : 0) : 0;
  // The form ends the page: with the keyboard up, its field and button show.
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    if (keyboard <= 0) return;
    const id = requestAnimationFrame(() => scroller.current?.scrollToEnd({ animated: false }));
    return () => cancelAnimationFrame(id);
  }, [keyboard]);
  return (
    <View style={[styles.ground, { paddingBottom: above }]}>
      <PhotoCover>
        <ScrollView
          ref={scroller}
          onContentSizeChange={() => keyboard > 0 && scroller.current?.scrollToEnd({ animated: false })}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.page, { paddingTop: insets.top, paddingBottom: aboveBar ? 0 : insets.bottom }]}
        >
          <View style={styles.top}>
            <CoverWordmark />
            {onClose ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t("app.label.close")} onPress={onClose} style={styles.close}>
                <Icon strokeWidth={2.25} name="x" size={CLOSE_MARK} color={colors.onPhoto} />
              </Pressable>
            ) : null}
          </View>
          <View style={styles.form}>
            <Text role="hero" tone="onPhoto">
              {headline ?? t(HEADLINE)}
            </Text>
            <Text tone="onPhotoSoft" style={styles.line}>
              {line ?? t(VALUE_LINE)}
            </Text>
            <View style={styles.fields}>{children}</View>
            {footer ? (
              <Text role="caption" tone="onPhotoFaint" style={styles.footer}>
                {footer}
              </Text>
            ) : null}
          </View>
        </ScrollView>
      </PhotoCover>
    </View>
  );
}

const CLOSE_MARK = 24;

const styles = StyleSheet.create({
  ground: { flex: 1, backgroundColor: colors.paper },
  page: { flexGrow: 1, justifyContent: "space-between" },
  // One 20pt side margin, the system's (MESITA-7616).
  top: { flexDirection: "row", justifyContent: "space-between", padding: DS.space.xl },
  // A 44pt target whose 24pt mark lines up with the margin.
  close: {
    width: DS.space.sizeRow,
    height: DS.space.sizeRow,
    marginTop: -space.sm,
    marginRight: -(DS.space.sizeRow - CLOSE_MARK) / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  form: { paddingHorizontal: DS.space.xl, paddingTop: DS.space["3xl"], paddingBottom: DS.space["2xl"] },
  line: { marginTop: space.sm },
  fields: { marginTop: DS.space["2xl"], gap: space.md },
  footer: { marginTop: space.lg, textAlign: "center" },
});
