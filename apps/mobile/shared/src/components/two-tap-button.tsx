import { useEffect, useState } from "react";
import { Pressable, StyleSheet } from "react-native";

import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { buttonHeight, businessColors as colors, disabledOpacity, pressedOpacity, radius, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

/** Team's two-tap rule: the first tap arms it ("Tap to confirm"), the
 *  second acts; five quiet seconds disarm it. The system's small capsule
 *  (MESITA-7507): grey at rest; armed, the main colour, or red for a
 *  destructive one. */
export function TwoTapButton({
  label,
  onConfirm,
  danger = false,
  busy = false,
  disabled = false,
}: {
  label: string;
  onConfirm: () => void;
  danger?: boolean;
  busy?: boolean;
  disabled?: boolean;
}) {
  const t = useT();
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(timer);
  }, [armed]);
  const off = busy || disabled;
  const fill = armed ? (danger ? colors.statusRed : colors.buttonMain) : colors.fill;
  const ink = armed ? (danger ? "danger" : "onButtonMain") : "ink";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={armed ? t("app.label.tapToConfirm", { label }) : label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={() => {
        if (!armed) return setArmed(true);
        setArmed(false);
        onConfirm();
      }}
      style={({ pressed }) => [styles.pill, { backgroundColor: fill }, pressed && { opacity: pressedOpacity }, off && { opacity: disabledOpacity }]}
    >
      {busy ? (
        <Spinner />
      ) : (
        <Text role="paySmall" tone={ink}>
          {armed ? t("app.label.tapToConfirm2") : label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: { minHeight: buttonHeight.small, paddingHorizontal: space.lg, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
});
