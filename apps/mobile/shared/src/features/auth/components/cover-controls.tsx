import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { DS } from "@/generated/design-system";
import { buttonHeight, colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

type ButtonProps = {
  label: string;
  busy?: boolean;
  disabled?: boolean;
  onPress: () => void;
  testID?: string;
  /** This install last signed in this way (MESITA-5334): a "Last used" tag. */
  lastUsed?: boolean;
};

/** "Last used" (MESITA-5334), a small white pill notched on the button's
 *  top edge at the right (MESITA-6333, Pato: "that last used tag looks like
 *  shit"): inside the button it ran into a centred label like "Continue with
 *  Google". The words stay English, as the web's. */
function LastUsedTag() {
  const t = useT();
  return (
    <View style={styles.tag} testID="last-used" pointerEvents="none">
      <Text role="caption" tone="ink">{t("signIn.label.lastUsed")}</Text>
    </View>
  );
}

/** Sign-up's action button (MESITA-6333: Mesita pink, never green), the
 *  design system's `primary` Button (MESITA-7616): a 50pt capsule of `tint`
 *  with dark `on-tint` words, 17pt semibold. On onboarding's pink ground
 *  (`onPink`) it turns over: white with `tint-text` words. */
export function ActionButton({
  label,
  busy = false,
  disabled = false,
  onPress,
  testID,
  lastUsed = false,
  onPink = false,
}: ButtonProps & { onPink?: boolean }) {
  const t = useT();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={lastUsed ? t("signIn.label.lastUsed2", { label }) : label}
      accessibilityState={{ disabled: busy || disabled, busy }}
      disabled={busy || disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.action, onPink && styles.actionOnPink, pressed && pressedStyle, disabled && { opacity: disabledOpacity }]}
    >
      {busy ? (
        <Spinner />
      ) : (
        <Text role="heading" tone={onPink ? "buttonPlain" : "onButtonMain"}>
          {label}
        </Text>
      )}
      {lastUsed && !busy ? <LastUsedTag /> : null}
    </Pressable>
  );
}

/** Continue with Apple or Google (MESITA-5405): an outlined capsule on the
 *  photo, the same 50pt as the action button, its 18pt mark before the word
 *  as the system's Button draws an icon (MESITA-7616). */
export function OutlineButton({
  label,
  icon,
  busy = false,
  disabled = false,
  onPress,
  testID,
  lastUsed = false,
}: ButtonProps & { icon: IconName }) {
  const t = useT();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={lastUsed ? t("signIn.label.lastUsed2", { label }) : label}
      accessibilityState={{ disabled: busy || disabled, busy }}
      disabled={busy || disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.outline, pressed && styles.outlinePressed, disabled && { opacity: disabledOpacity }]}
    >
      {busy ? <Spinner onInk /> : <Icon name={icon} size={18} color={colors.onPhoto} />}
      <Text role="heading" tone="onPhoto">
        {label}
      </Text>
      {lastUsed ? <LastUsedTag /> : null}
    </Pressable>
  );
}

export function CoverNote({ children, error = false }: { children: string; error?: boolean }) {
  return (
    <View style={[styles.note, error && styles.error]} accessibilityLiveRegion="polite">
      <Text role="small" tone={error ? "danger" : "onPhoto"}>
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // The system's Button: a 50pt capsule (MESITA-7616).
  action: { height: buttonHeight.main, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.buttonMain },
  actionOnPink: { backgroundColor: colors.onPhoto },
  outline: {
    height: buttonHeight.main,
    flexDirection: "row",
    gap: space.sm,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.onPhotoBorder,
  },
  outlinePressed: { backgroundColor: colors.onPhotoTint },
  note: { paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.lg, backgroundColor: colors.onPhotoFill },
  error: { backgroundColor: colors.paper },
  // Centred on the top border: half above it, half over the pill's edge.
  tag: {
    position: "absolute",
    top: -DS.space.xl / 2,
    right: space.xl,
    height: DS.space.xl,
    justifyContent: "center",
    paddingHorizontal: space.sm,
    borderRadius: radius.full,
    backgroundColor: colors.onPhoto,
  },
});
