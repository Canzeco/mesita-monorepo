import { useEffect, useRef, type ComponentRef, type ReactNode } from "react";
import { useT } from "@/lib/i18n/useT";
import { Platform, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CoverWordmark, PhotoCover } from "@/components/photo-cover";
import { Text } from "@/components/text";
import { useKeyboardHeight } from "@/components/use-keyboard-height";
import { DS } from "@/generated/design-system";
import { colors, space } from "@/theme";

import { HEADLINE, VALUE_LINE } from "../model";

type Props = {
  children: ReactNode;
  footer?: string;
  /** The headline and its line when a link says more (a gift, a Pay QR). */
  headline?: string;
  line?: string;
};

/** The sign-in photo: the wordmark, the headline, the line, then the form. */
export function CoverPage({ children, footer, headline, line }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  // A raised keyboard is cleared, so the button stays visible above it.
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
          contentContainerStyle={[styles.page, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
        >
          <View style={styles.top}>
            <CoverWordmark />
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

const styles = StyleSheet.create({
  ground: { flex: 1, backgroundColor: colors.paper },
  page: { flexGrow: 1, justifyContent: "space-between" },
  // One 20pt side margin, the system's (MESITA-7616).
  top: { flexDirection: "row", justifyContent: "space-between", padding: DS.space.xl },
  form: { paddingHorizontal: DS.space.xl, paddingTop: DS.space["3xl"], paddingBottom: DS.space["2xl"] },
  line: { marginTop: space.sm },
  fields: { marginTop: DS.space["2xl"], gap: space.md },
  footer: { marginTop: space.lg, textAlign: "center" },
});
