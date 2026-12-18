import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { colors, disabledOpacity, pressedStyle, radius } from "@/theme";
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

/** Sign-up's action button (MESITA-6333: Mesita pink, never green). On the
 *  sign-in photo it is pink with white words; on onboarding's pink ground
 *  (`onPink`) it turns over: white with pink words. */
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
        <Spinner onInk={!onPink} />
      ) : (
        <Text role="strong" tone={onPink ? "signUp" : "onPhoto"}>
          {label}
        </Text>
      )}
      {lastUsed && !busy ? <LastUsedTag /> : null}
    </Pressable>
  );
}

/** Continue with Apple or Google (MESITA-5405): the web's outlined pill on
 *  the photo, the same 56px as the action button. */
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
      <Text role="strong" tone="onPhoto">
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
  // 56px and fully round, as the web (MESITA-5298).
  action: { height: 56, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.signUp },
  actionOnPink: { backgroundColor: colors.onPhoto },
  outline: {
    height: 56,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.onPhotoBorder,
  },
  outlinePressed: { backgroundColor: colors.onPhotoTint },
  note: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.lg, backgroundColor: colors.onPhotoFill },
  error: { backgroundColor: colors.paper },
  // Centred on the top border: half above it, half over the pill's edge.
  tag: {
    position: "absolute",
    top: -10,
    right: 24,
    height: 20,
    justifyContent: "center",
    paddingHorizontal: 8,
    borderRadius: radius.full,
    backgroundColor: colors.onPhoto,
  },
});
