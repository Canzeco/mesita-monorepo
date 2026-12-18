import type { NativeStackHeaderProps } from "expo-router";
import { useRef, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, type IconName } from "@/components/icon";
import { TaskHeader } from "@/components/task-header";
import { Text } from "@/components/text";
import { colors, pressedStyle, radius, space, text, tracking, weight } from "@/theme";
import { useT } from "@/lib/i18n/useT";

// THE WEB'S PAGE HEADER, DRAWN (Pato, 2026-11-28, MESITA-5102: "Use Mesita
// own components for both bottom menu and headers"). Copied from
// the deleted web guest app's nav/Screen.tsx (ScreenHeader, MESITA-6289):
// white, a hairline under it, a 40pt bordered square with ChevronLeft, the
// title centred in text-xl semibold tight, the right slot in the same square.
// Every stack draws it through `headerOptions.header`, so a screen only
// names its title; no screen imports this file to get a header.

/** The square every header button wears (the deleted web guest app's HEADER_BUTTON_CLASS). */
export function HeaderButton({
  icon,
  label,
  onPress,
  disabled = false,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.square, pressed && pressedStyle, disabled && styles.off]}
    >
      <Icon name={icon} size={20} strokeWidth={2.25} />
    </Pressable>
  );
}

/** One header: back (or a spacer), the title, the right slot. A page that
 *  says its own name (a person's) has an empty title, and no hairline. */
function Header({
  title,
  onBack,
  right,
}: {
  title: string;
  /** Null: no back, a spacer keeps the title centred. */
  onBack: (() => void) | null;
  right?: ReactNode;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + space.sm }, title ? styles.rule : null]}>
      <View style={styles.side}>
        {onBack ? <HeaderButton icon="chevron-left" label={t("app.label.back")} onPress={onBack} /> : <View style={styles.spacer} />}
      </View>
      <Text role="heading" numberOfLines={1} style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <View style={[styles.side, styles.end]}>{right}</View>
    </View>
  );
}

/** The stack's `header`: reads the screen's title, its headerRight and
 *  headerBackVisible, and pops once per tap. */
function StackHeader({ navigation, options, route, back, task }: NativeStackHeaderProps & { task?: boolean }) {
  const popping = useRef(false);
  // A TAB'S OWN PAGE HAS NO BACK (MESITA-6689): canGoBack() reaches past
  // this stack into the tab bar's history, so Me's own page showed a Back
  // that jumped to Home. Any other page keeps it, even the first in its
  // stack: Home's Earn 50% opens Me › Referrals, and Back returns to Home
  // (MESITA-6724).
  const tabRoot = navigation.getParent()?.getState()?.type === "tab" && route.name === "index";
  const canBack = options.headerBackVisible !== false && (back !== undefined || (!tabRoot && navigation.canGoBack()));
  const onBack = canBack
    ? () => {
        if (popping.current) return;
        popping.current = true;
        navigation.goBack();
        setTimeout(() => {
          popping.current = false;
        }, 400);
      }
    : null;
  const title = typeof options.title === "string" ? options.title : route.name;
  const right = options.headerRight?.({ tintColor: colors.ink, canGoBack: canBack });
  return task ? <TaskHeader title={title} back={onBack} right={right} /> : <Header title={title} onBack={onBack} right={right} />;
}

/** What every Stack wears: the drawn header, the grey page under it. */
export const headerOptions = {
  contentStyle: { backgroundColor: colors.page },
  statusBarStyle: "dark",
  header: (props: NativeStackHeaderProps) => <StackHeader {...props} />,
} as const;

/** The same, in the one header of Pay, Tickets and Reserve (MESITA-6794): the
 *  Pay and Wallet stacks, and Me's cards. */
export const taskHeaderOptions = {
  ...headerOptions,
  header: (props: NativeStackHeaderProps) => <StackHeader {...props} task />,
} as const;

/** ONE HEADER HEIGHT (Pato, 2026-11-29, MESITA-5210: "standardize headers
 *  at 56px"), the deleted web guest app's header-size.ts: every top band is 56pt under the
 *  status bar, 8 over and under a 40pt control. Home, Reservations, Pay and
 *  this stack header all wear it; pushed pages were 60 with 44pt squares. */
export const HEADER_HEIGHT = 56;
export const HEADER_CONTROL = 40;

const styles = StyleSheet.create({
  // grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 h-14 bg-card: 8 + 40 + 8
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingBottom: space.sm,
    backgroundColor: colors.paper,
  },
  rule: { borderBottomWidth: 1, borderBottomColor: colors.border },
  side: { flex: 1, minWidth: HEADER_CONTROL, flexDirection: "row" },
  end: { justifyContent: "flex-end", minHeight: HEADER_CONTROL },
  spacer: { width: HEADER_CONTROL, height: HEADER_CONTROL },
  off: { opacity: 0.5 },
  // text-xl font-semibold tracking-tight, centred, one line
  title: {
    ...text.xl,
    fontWeight: weight.semibold,
    letterSpacing: text.xl.fontSize * tracking.tight,
    textAlign: "center",
    flexShrink: 1,
  },
  // h-10 w-10 rounded-xl border bg-card
  square: {
    width: HEADER_CONTROL,
    height: HEADER_CONTROL,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
    alignItems: "center",
    justifyContent: "center",
  },
});
