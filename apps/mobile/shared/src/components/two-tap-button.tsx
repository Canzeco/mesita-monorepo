import { useEffect, useState } from "react";
import { Pressable, StyleSheet } from "react-native";

import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { businessColors as colors, disabledOpacity, pressedStyle, radius } from "@/theme";
import { useT } from "@/lib/i18n/useT";

/** Team's two-tap rule: the first tap arms it ("Tap to confirm"), the
 *  second acts; five quiet seconds disarm it. */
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
  const fill = armed ? (danger ? colors.danger : colors.business) : colors.paper;
  const ink = armed ? (danger ? "onInk" : "onBusiness") : "ink";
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
      style={({ pressed }) => [styles.pill, { backgroundColor: fill, borderColor: armed ? fill : colors.border }, pressed && pressedStyle, off && { opacity: disabledOpacity }]}
    >
      {busy ? (
        <Spinner />
      ) : (
        <Text role="label" tone={ink}>
          {armed ? t("app.label.tapToConfirm2") : label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: { height: 40, paddingHorizontal: 16, borderRadius: radius.full, borderWidth: 1, alignItems: "center", justifyContent: "center" },
});
