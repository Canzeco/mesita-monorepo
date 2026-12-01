import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { colors, disabledOpacity, pressedStyle, radius } from "@/theme";

type ButtonProps = { label: string; busy?: boolean; disabled?: boolean; onPress: () => void; testID?: string };

/** The phone's green button. */
export function GreenButton({ label, busy = false, disabled = false, onPress, testID }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy || disabled, busy }}
      disabled={busy || disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.green, pressed && pressedStyle, disabled && { opacity: disabledOpacity }]}
    >
      {busy ? (
        <Spinner onInk />
      ) : (
        <Text role="strong" tone="onPhoto">
          {label}
        </Text>
      )}
    </Pressable>
  );
}

/** Continue with Apple or Google (MESITA-5405): the web's outlined pill on
 *  the photo, the same 56px as the green button. */
export function OutlineButton({
  label,
  icon,
  busy = false,
  disabled = false,
  onPress,
  testID,
}: ButtonProps & { icon: IconName }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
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
  green: { height: 56, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.phone },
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
});
