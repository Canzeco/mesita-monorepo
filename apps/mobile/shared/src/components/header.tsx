import type { NativeStackHeaderProps } from "expo-router";
import { useRef, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, type IconName } from "@/components/icon";
import { TaskHeader } from "@/components/task-header";
import { Text } from "@/components/text";
import { colors, pressedStyle, space, text } from "@/theme";
import { useT } from "@/lib/i18n/useT";

// THE SYSTEM'S NAVBAR, DRAWN (docs/design/design-system.md › NavBar,
// MESITA-7513; Pato, 2026-11-28, MESITA-5102: "Use Mesita own components for
// both bottom menu and headers"). A 44pt bar on paper with a hairline under
// it: Back is a pink chevron and the name of where it returns, the title is
// centred in the 17pt headline, at most one action on the right as a pink
// icon. Every stack draws it through `headerOptions.header`, so a screen only
// names its title; no screen imports this file to get a header.

/** The NavBar's one right action: a pink icon in a 44pt target, no frame. */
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
      style={({ pressed }) => [styles.action, pressed && pressedStyle, disabled && styles.off]}
    >
      <Icon name={icon} size={22} strokeWidth={2.25} color={colors.navTint} />
    </Pressable>
  );
}

/** A route's own name ("index", "[id]") is no word for Back to say. */
function backWord(title: string | undefined, fallback: string): string {
  if (!title || !/[A-Z\s\u00C0-\u024F]/.test(title)) return fallback;
  return title;
}

/** One bar: Back (or a spacer), the title, the right slot. A page that
 *  says its own name (a person's) has an empty title, and no hairline. */
function Header({
  title,
  onBack,
  backTitle,
  right,
}: {
  title: string;
  /** Null: no back, a spacer keeps the title centred. */
  onBack: (() => void) | null;
  /** Where Back returns; "Back" when it has no name. */
  backTitle?: string;
  right?: ReactNode;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const word = backWord(backTitle, t("app.label.back"));
  return (
    <View style={[styles.header, { paddingTop: insets.top }, title ? styles.rule : null]}>
      <View style={styles.side}>
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("app.label.back")}
            onPress={onBack}
            hitSlop={4}
            style={({ pressed }) => [styles.back, pressed && pressedStyle]}
          >
            <Icon name="chevron-left" size={24} strokeWidth={2.5} color={colors.navTint} />
            <Text numberOfLines={1} style={styles.backWord}>
              {word}
            </Text>
          </Pressable>
        ) : null}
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
  const right = options.headerRight?.({ tintColor: colors.navTint, canGoBack: canBack });
  return task ? (
    <TaskHeader title={title} back={onBack} right={right} />
  ) : (
    <Header title={title} onBack={onBack} backTitle={back?.title} right={right} />
  );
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

/** ONE BAND HEIGHT (Pato, 2026-11-29, MESITA-5210: "standardize headers
 *  at 56px"): Home's row, the lens bar and the page tabs are 56pt under the
 *  status bar, 8 over and under a 40pt control. The stack's NavBar is the
 *  system's 44pt bar (MESITA-7513). */
export const HEADER_HEIGHT = 56;
export const HEADER_CONTROL = 40;

/** The system's bar height and touch target. */
const BAR = 44;

const styles = StyleSheet.create({
  // .nb .bar: grid 1fr auto 1fr, 44 high, paper, padding 0 sm
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: space.sm,
    backgroundColor: colors.paper,
  },
  rule: { borderBottomWidth: 1, borderBottomColor: colors.hairline },
  side: { flex: 1, minHeight: BAR, flexDirection: "row", alignItems: "center" },
  end: { justifyContent: "flex-end" },
  off: { opacity: 0.5 },
  // .back: chevron + the name of where it returns, 17pt tint-text
  back: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: BAR, paddingRight: space.sm, flexShrink: 1 },
  backWord: { ...text.lg, color: colors.navTint, flexShrink: 1 },
  // .bar b: 17pt semibold, centred, one line
  title: { textAlign: "center", flexShrink: 1, maxWidth: "60%" },
  // .rt: a 44pt target, no frame
  action: { minWidth: BAR, minHeight: BAR, alignItems: "center", justifyContent: "center" },
});
